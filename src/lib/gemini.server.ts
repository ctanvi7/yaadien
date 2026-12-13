import { splitLocalStoryBeats } from "./local-visual-plan";
import {
  redactIllustrationDiagnostics,
  type IllustrationDiagnostics,
} from "./illustration-diagnostics";
import {
  improveIllustration,
  illustrationReviewResponseSchema,
  illustrationReviewSchema,
} from "./illustration-quality.server";
import {
  checkStoryboard,
  storyboardResponseSchema,
  STORYBOARD_DIRECTION,
} from "./storyboard-planning";
import { describeWatercolorPrompt, buildWatercolorPrompt } from "./watercolor-prompt";
import {
  CLOUDFLARE_IMAGE_MODEL,
  parseCloudflareImageSteps,
  runCloudflareImage,
} from "./cloudflare-image.server";
import { readQuotaResponse } from "./gemini-quota";
import { sniffRecordingMime } from "./audio-utils";
import { normalizeLanguage } from "./story-language";
import {
  parseSpeechResponse,
  speechErrorCode,
  speechInstruction,
  speechResponseSchema,
  transcriptionResult,
} from "./speech-response";
import {
  MAX_AUDIO_BASE64_CHARS,
  correctionPayloadSchema,
  normalizeSceneTimings,
  providerScenePlanPayloadSchema,
  type AiErrorResult,
  type AiStatusResult,
  type CorrectionResult,
  type SceneImageResult,
  type SceneVisualSpec,
  type StoryArtBible,
  type StoryCharacter,
  type ScenePlanResult,
  type PlanningRequestTiming,
  type TranscribeResult,
  type TranscriptSegment,
} from "./gemini-types";

const DEFAULT_TRANSCRIPTION_MODEL = "gemini-3.1-flash-lite";
const DEFAULT_TEXT_MODEL = "gemini-2.5-flash";
const DEFAULT_IMAGE_MODEL = "gemini-2.5-flash-image";
const DEFAULT_API_BASE = "https://generativelanguage.googleapis.com/v1beta";
const MODEL_CHECK_TIMEOUT_MS = 5_000;
const MODEL_CACHE_MS = 10 * 60_000;
const modelChecks = new Map<string, number>();
type Operation =
  | "transcription"
  | "memory correction"
  | "scene planning"
  | "image generation"
  | "illustration review";

function timeoutSetting(value: string | undefined, fallback: number): number {
  const ms = Number(value);
  return Number.isInteger(ms) && ms >= 1_000 && ms <= 300_000 ? ms : fallback;
}

export interface GeminiRuntimeConfig {
  apiKey: string | null;
  textModel: string;
  transcriptionModel: string;
  sttUrl: string | undefined;
  sttModel: string | undefined;
  sttKey: string | undefined;
  imageModel: string;
  imageProvider: string;
  cloudflareAccountId: string;
  cloudflareApiToken: string;
  apiBase: string;
  textTimeoutMs: number;
  transcriptionTimeoutMs: number;
  imageTimeoutMs: number;
  cloudflareImageSteps: number;
  imageReviewModel: string | undefined;
}

export function readGeminiConfig(
  env: Record<string, string | undefined> = process.env,
): GeminiRuntimeConfig {
  const rawKey = env["GEMINI_API_KEY"]?.trim() ?? "";
  const textModel = env["GEMINI_MODEL"]?.trim().replace(/^models\//, "") || DEFAULT_TEXT_MODEL;
  const imageModel =
    env["GEMINI_IMAGE_MODEL"]?.trim().replace(/^models\//, "") || DEFAULT_IMAGE_MODEL;
  const rawBase = env["GEMINI_API_BASE"]?.trim() || DEFAULT_API_BASE;
  const apiBase = /^https?:\/\//i.test(rawBase) ? rawBase.replace(/\/+$/, "") : DEFAULT_API_BASE;

  return {
    apiKey: rawKey.length > 0 ? rawKey : null,
    textModel,
    transcriptionModel:
      env["GEMINI_TRANSCRIPTION_MODEL"]?.trim().replace(/^models\//, "") ||
      DEFAULT_TRANSCRIPTION_MODEL,
    sttUrl: env["STT_TRANSCRIPTIONS_URL"]?.trim(),
    sttModel: env["STT_MODEL"]?.trim(),
    sttKey: env["STT_API_KEY"]?.trim(),
    imageModel,
    imageProvider: env["IMAGE_PROVIDER"]?.trim().toLowerCase() || "gemini",
    cloudflareAccountId: env["CLOUDFLARE_ACCOUNT_ID"]?.trim() ?? "",
    cloudflareApiToken: env["CLOUDFLARE_API_TOKEN"]?.trim() ?? "",
    apiBase,
    transcriptionTimeoutMs: timeoutSetting(env["GEMINI_TRANSCRIPTION_TIMEOUT_MS"], 30_000),
    textTimeoutMs: timeoutSetting(env["GEMINI_TEXT_TIMEOUT_MS"], 45_000),
    imageReviewModel:
      env["ILLUSTRATION_QUALITY_CHECK"] === "true"
        ? env["GEMINI_VISION_MODEL"]?.trim().replace(/^models\//, "") || DEFAULT_TEXT_MODEL
        : undefined,
    cloudflareImageSteps: parseCloudflareImageSteps(env["CLOUDFLARE_IMAGE_STEPS"]),
    imageTimeoutMs: timeoutSetting(env["GEMINI_IMAGE_TIMEOUT_MS"], 60_000),
  };
}

function hasCloudflareCredentials(cfg: GeminiRuntimeConfig): boolean {
  return /^[a-f0-9]{32}$/i.test(cfg.cloudflareAccountId) && Boolean(cfg.cloudflareApiToken);
}

function hasImageCredentials(cfg: GeminiRuntimeConfig): boolean {
  if (cfg.imageProvider === "cloudflare") {
    return hasCloudflareCredentials(cfg);
  }
  return cfg.imageProvider === "gemini" && (Boolean(cfg.apiKey) || hasCloudflareCredentials(cfg));
}

export function getGeminiStatus(
  env: Record<string, string | undefined> = process.env,
): AiStatusResult {
  const cfg = readGeminiConfig(env);
  return {
    configured: Boolean(cfg.apiKey),
    transcriptionConfigured: Boolean(cfg.apiKey || (cfg.sttUrl && cfg.sttModel)),
    transcriptionModel: cfg.transcriptionModel,
    // Retry delays are already charged to the Gemini generation budget.
    transcriptionClientTimeoutMs:
      (cfg.apiKey ? MODEL_CHECK_TIMEOUT_MS + cfg.transcriptionTimeoutMs : 0) +
      (cfg.sttUrl && cfg.sttModel ? Math.min(cfg.transcriptionTimeoutMs, 25_000) : 0) +
      10_000,
    textModel: cfg.textModel,
    imageModel: cfg.imageProvider === "cloudflare" ? CLOUDFLARE_IMAGE_MODEL : cfg.imageModel,
    imageConfigured: hasImageCredentials(cfg),
    illustrationDebug: env["ILLUSTRATION_DEBUG"] === "true",
  };
}

function notConfiguredError(): AiErrorResult {
  return {
    ok: false,
    code: "AI_NOT_CONFIGURED",
    message: "AI not configured",
  };
}

function extractJsonString(rawText: string): string {
  const trimmed = rawText.trim();
  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
  if (fenced?.[1]) return fenced[1].trim();
  const firstBrace = trimmed.indexOf("{");
  const lastBrace = trimmed.lastIndexOf("}");
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    return trimmed.slice(firstBrace, lastBrace + 1);
  }
  return trimmed;
}

interface GeminiCandidatePart {
  text?: string;
  thought?: boolean;
  inlineData?: { mimeType?: string; data?: string };
  inline_data?: { mime_type?: string; data?: string };
}

interface GeminiResponseBody {
  candidates?: Array<{
    finishReason?: string;
    content?: {
      parts?: GeminiCandidatePart[];
    };
  }>;
}

type ProviderResult = { ok: true; payload: GeminiResponseBody } | AiErrorResult;
type ProviderAttempt =
  | { ok: true; payload: unknown }
  | { ok: false; status: number | null; reason: string; retryAfterMs: number; exhausted?: boolean };

function providerStatus(payload: unknown, fallback: string): string {
  const status = (payload as { error?: { status?: unknown } } | null)?.error?.status;
  const allowed = [
    "NOT_FOUND",
    "INVALID_ARGUMENT",
    "PERMISSION_DENIED",
    "UNAUTHENTICATED",
    "RESOURCE_EXHAUSTED",
    "UNAVAILABLE",
    "INTERNAL",
    "DEADLINE_EXCEEDED",
    "FAILED_PRECONDITION",
  ];
  return typeof status === "string" && allowed.includes(status) ? status : fallback;
}

type AttemptTiming = Pick<PlanningRequestTiming, "outcome" | "httpStatus" | "responseHeadersMs">;

async function callProvider(
  cfg: GeminiRuntimeConfig,
  model: string,
  operation: Operation,
  phase: "model-check" | "generate",
  timeoutMs: number,
  attempt: number,
  fetchImpl: typeof fetch,
  body?: string,
  onAttempt?: (timing: AttemptTiming) => void,
): Promise<ProviderAttempt> {
  const started = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let status: number | null = null;
  let headersMs: number | null = null;
  let outcome = "success";
  let quota: ReturnType<typeof readQuotaResponse> | undefined;
  try {
    const endpoint = phase === "generate" ? ":generateContent" : "";
    const response = await fetchImpl(
      `${cfg.apiBase}/models/${encodeURIComponent(model)}${endpoint}`,
      {
        method: body === undefined ? "GET" : "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": cfg.apiKey ?? "" },
        ...(body === undefined ? {} : { body }),
        signal: controller.signal,
        redirect: "manual",
      },
    );
    status = response.status;
    headersMs = Date.now() - started;
    const payload: unknown = await response.json().catch(() => null);
    if (controller.signal.aborted) throw new Error("timeout");
    if (!response.ok || !payload || typeof payload !== "object") {
      outcome = response.ok ? "INVALID_RESPONSE" : providerStatus(payload, "HTTP_ERROR");
      quota = readQuotaResponse(payload, response.headers.get("retry-after"));
      return { ok: false, status, reason: outcome, ...quota };
    }
    return { ok: true, payload };
  } catch {
    outcome = controller.signal.aborted ? "TIMEOUT" : "NETWORK_ERROR";
    return { ok: false, status, reason: outcome, retryAfterMs: 0 };
  } finally {
    clearTimeout(timer);
    onAttempt?.({
      httpStatus: status,
      responseHeadersMs: headersMs,
      outcome:
        outcome === "TIMEOUT"
          ? "timeout"
          : outcome === "NETWORK_ERROR"
            ? "network-error"
            : outcome === "INVALID_RESPONSE"
              ? "invalid-response"
              : outcome === "success"
                ? "success"
                : "http-error",
    });
    console.info("[yaadein:gemini]", {
      operation,
      phase,
      model: /^[a-zA-Z0-9._-]{1,100}$/.test(model) ? model : "(invalid model name)",
      attempt,
      durationMs: Date.now() - started,
      httpStatus: status,
      responseHeadersMs: headersMs,
      requestBytes: body === undefined ? 0 : new TextEncoder().encode(body).byteLength,
      outcome,
      ...(status === 429 ? { quota } : {}),
    });
  }
}

function operationError(operation: Operation, message: string): AiErrorResult {
  return { ok: false, code: "UPSTREAM_ERROR", message: `Gemini ${operation}: ${message}` };
}

async function checkModel(
  cfg: GeminiRuntimeConfig,
  model: string,
  operation: Operation,
  fetchImpl: typeof fetch,
): Promise<AiErrorResult | null> {
  const cacheKey = `${cfg.apiBase}
${model}`;
  const useCache = fetchImpl === globalThis.fetch;
  if (useCache && (modelChecks.get(cacheKey) ?? 0) > Date.now()) return null;
  const result = await callProvider(
    cfg,
    model,
    operation,
    "model-check",
    MODEL_CHECK_TIMEOUT_MS,
    1,
    fetchImpl,
  );
  if (!result.ok) {
    if (operation === "transcription" && [401, 403, 404].includes(result.status ?? 0)) {
      return {
        ok: false,
        code: speechErrorCode(result.status),
        message: "The speech model could not be accessed.",
      };
    }
    if (result.status === 404) {
      return operationError(
        operation,
        `model "${model}" was not found or is unavailable to this API key. Check the configured model name (HTTP 404).`,
      );
    }
    if (result.status === 401 || result.status === 403) {
      return operationError(
        operation,
        `model access was denied (HTTP ${result.status}). Check the API key and model access.`,
      );
    }
    // A temporary catalog outage must not prevent the generation endpoint from being tried.
    return null;
  }
  const metadata = result.payload as {
    supportedGenerationMethods?: unknown;
    inputModalities?: unknown;
    outputModalities?: unknown;
  };
  const image = operation === "image generation";
  const needsAudio = operation === "transcription" || operation === "memory correction";
  const lacks = (values: unknown, value: string) =>
    Array.isArray(values) &&
    !values.some((item) => typeof item === "string" && item.toUpperCase() === value);
  if (
    (Array.isArray(metadata.supportedGenerationMethods) &&
      !metadata.supportedGenerationMethods.includes("generateContent")) ||
    (image && lacks(metadata.outputModalities, "IMAGE")) ||
    (needsAudio && lacks(metadata.inputModalities, "AUDIO"))
  ) {
    console.info("[yaadein:gemini]", {
      operation,
      phase: "model-check",
      model,
      outcome: "UNSUPPORTED_MODEL",
    });
    if (operation === "transcription")
      return {
        ok: false,
        code: "TRANSCRIPTION_MODEL_UNAVAILABLE",
        message: "This model cannot transcribe audio.",
      };
    return operationError(operation, `model "${model}" does not support this operation.`);
  }
  // Cache only the shared capability check. Validate modalities again on a fresh check
  // when changing operation or model, since the catalog may omit modality fields.
  if (useCache && !metadata.inputModalities && !metadata.outputModalities) {
    if (modelChecks.size >= 32) modelChecks.clear();
    modelChecks.set(cacheKey, Date.now() + MODEL_CACHE_MS);
  }
  return null;
}

async function postGenerateContent(
  cfg: GeminiRuntimeConfig,
  model: string,
  body: Record<string, unknown>,
  operation: Operation,
  fetchImpl: typeof fetch = fetch,
  onAttempt?: (timing: AttemptTiming) => void,
): Promise<ProviderResult> {
  if (!cfg.apiKey) return notConfiguredError();
  if (!/^[a-zA-Z0-9._-]{1,100}$/.test(model))
    return operationError(operation, "invalid model name.");
  // Planning uses one request path. Gemini validates model access during generation.
  if (operation !== "scene planning") {
    const modelError = await checkModel(cfg, model, operation, fetchImpl);
    if (modelError) return modelError;
  }

  const image = operation === "image generation";
  const deadline =
    Date.now() +
    (image
      ? cfg.imageTimeoutMs
      : operation === "transcription"
        ? cfg.transcriptionTimeoutMs
        : cfg.textTimeoutMs);
  const requestBody = JSON.stringify(body);
  for (let attempt = 1; ; attempt++) {
    const result = await callProvider(
      cfg,
      model,
      operation,
      "generate",
      Math.max(1, deadline - Date.now()),
      attempt,
      fetchImpl,
      requestBody,
      onAttempt,
    );
    if (result.ok) return { ok: true, payload: result.payload as GeminiResponseBody };

    const status = result.status;
    if (image && status === 429 && result.exhausted) {
      return {
        ok: false,
        code: "IMAGE_QUOTA_EXHAUSTED",
        retryAfterMs: Math.max(60_000, result.retryAfterMs),
        message:
          "This Gemini project has no image quota available for the configured model. Check its limits in Google AI Studio. Your audio story is ready to play.",
      };
    }
    if (operation === "scene planning" && status === 429 && result.exhausted) {
      return {
        ...operationError(operation, "Gemini planning quota is exhausted."),
        planningFailure: "provider-quota",
      };
    }
    const rejected = result.reason !== "TIMEOUT" && (status === 429 || status === 503);
    const transientText =
      !image &&
      (status === 500 || status === 502 || status === 504 || result.reason === "NETWORK_ERROR");
    const delay = Math.max(500 * 2 ** (attempt - 1), result.retryAfterMs);
    // Image retries are limited to explicit rate-limit/unavailable rejections.
    // A lost response or deadline may mean the provider already painted the image.
    // Retry only explicit temporary rejections for planning. A timeout or lost response can still have reached Gemini.
    const canRetry =
      operation === "scene planning"
        ? rejected &&
          attempt === 1 &&
          (status === 503 || (status === 429 && result.retryAfterMs > 0))
        : operation === "transcription"
          ? status === 503 && rejected && attempt < 3
          : image && status === 429
            ? rejected && attempt === 1 && result.retryAfterMs > 0
            : (rejected || transientText) && attempt < 3;
    if (canRetry && delay + 1000 < deadline - Date.now()) {
      await new Promise((resolve) => setTimeout(resolve, delay));
      continue;
    }
    if (image && status === 429) {
      const retryAfterMs = Math.max(result.retryAfterMs, delay);
      return {
        ok: false,
        code: "IMAGE_RATE_LIMITED",
        retryAfterMs,
        message: `Gemini is temporarily rate limiting illustrations. Try this scene again in about ${Math.ceil(retryAfterMs / 1000)} seconds, or play the audio story now.`,
      };
    }
    if (result.reason === "TIMEOUT") {
      return {
        ok: false,
        code: "UPSTREAM_TIMEOUT",
        message:
          operation === "transcription"
            ? "Gemini did not finish transcribing this recording. Try again or enter a transcript below. Your original voice is saved."
            : `Gemini ${operation} timed out. Please try again.`,
      };
    }
    if (operation === "transcription" && (status === 429 || status === 503)) {
      return {
        ok: false,
        code: status === 429 ? "TRANSCRIPTION_RATE_LIMITED" : "TRANSCRIPTION_UNAVAILABLE",
        message:
          status === 429
            ? "The transcription service is at its limit."
            : "The transcription service is temporarily unavailable.",
      };
    }
    if (operation === "transcription" && status && [400, 401, 403, 404].includes(status)) {
      return {
        ok: false,
        code: speechErrorCode(status),
        message: "The speech service rejected the request.",
      };
    }
    if (status === 404)
      return operationError(
        operation,
        `configured model "${model}" could not serve this request (HTTP 404).`,
      );
    if (status === 401 || status === 403)
      return operationError(operation, `credentials or model access denied (HTTP ${status}).`);
    if (status === 400)
      return {
        ...operationError(operation, `model "${model}" rejected the request (HTTP 400).`),
        ...(operation === "scene planning" ? { planningFailure: "request-rejected" as const } : {}),
      };
    if (result.reason === "INVALID_RESPONSE") {
      return {
        ok: false,
        code: "INVALID_RESPONSE",
        message: `Gemini ${operation} returned an unreadable response.`,
      };
    }
    return {
      ...operationError(
        operation,
        status ? `provider request failed (HTTP ${status}).` : "could not reach the provider.",
      ),
      ...(operation === "transcription" && (!status || status >= 500)
        ? { providerOutcomeUncertain: true }
        : {}),
    };
  }
}

function readFirstTextPart(payload: GeminiResponseBody): string | null {
  const parts = payload.candidates?.[0]?.content?.parts;
  if (!Array.isArray(parts)) return null;
  const joined = parts
    .map((p) => (p && !p.thought && typeof p.text === "string" ? p.text : ""))
    .join("\n")
    .trim();
  return joined.length > 0 ? joined : null;
}

function readFirstImagePart(
  payload: GeminiResponseBody,
): { mimeType: string; data: string } | null {
  const parts = payload.candidates?.[0]?.content?.parts;
  if (!Array.isArray(parts)) return null;
  for (const part of parts) {
    const data = part?.inlineData?.data ?? part?.inline_data?.data;
    const mimeType = part?.inlineData?.mimeType ?? part?.inline_data?.mime_type;
    if (
      typeof mimeType === "string" &&
      /^(image\/(png|jpeg|webp))$/.test(mimeType) &&
      typeof data === "string" &&
      data.length > 0 &&
      data.length <= 16 * 1024 * 1024 &&
      data.length % 4 === 0 &&
      /^[A-Za-z0-9+/]+={0,2}$/.test(data)
    ) {
      return { mimeType, data };
    }
  }
  return null;
}

type TranscriptionInput = {
  audioBase64: string;
  mimeType: string;
  durationSec: number;
  languageHint?: string | undefined;
};

function speechThinkingConfig(model: string) {
  if (/^gemini-3(?:\.[156])?-flash(?:-lite)?(?:$|-preview)/.test(model))
    return { thinkingLevel: "minimal" };
  if (/^gemini-2\.5-flash(?:-|$)/.test(model)) return { thinkingBudget: 0 };
  return undefined;
}

export async function probeGeminiText(
  cfg: GeminiRuntimeConfig = readGeminiConfig(),
  fetchImpl: typeof fetch = fetch,
) {
  const result = await postGenerateContent(
    cfg,
    cfg.transcriptionModel,
    {
      contents: [{ parts: [{ text: "Reply with OK only." }] }],
      generationConfig: {
        maxOutputTokens: 128,
        thinkingConfig: speechThinkingConfig(cfg.transcriptionModel),
      },
    },
    "transcription",
    fetchImpl,
  );
  return result.ok ? Boolean(readFirstTextPart(result.payload)) : false;
}

export async function runTranscribeMemory(
  input: TranscriptionInput,
  cfg: GeminiRuntimeConfig = readGeminiConfig(),
  fetchImpl: typeof fetch = fetch,
): Promise<TranscribeResult> {
  const alternate = Boolean(cfg.sttUrl && cfg.sttModel);
  if (!cfg.apiKey && !alternate) return notConfiguredError();
  if (input.audioBase64.length > MAX_AUDIO_BASE64_CHARS) {
    return {
      ok: false,
      code: "PAYLOAD_TOO_LARGE",
      message: "Audio recording exceeds the 12 MB limit.",
    };
  }

  let mimeType: string | undefined;
  try {
    if (
      input.audioBase64.length % 4 !== 0 ||
      /[^A-Za-z0-9+/]/.test(input.audioBase64.replace(/={1,2}$/, ""))
    )
      throw new Error("Invalid audio data");
    mimeType = sniffRecordingMime(
      Uint8Array.from(atob(input.audioBase64.slice(0, 44)), (char) => char.charCodeAt(0)),
    );
  } catch {
    // Invalid encoding is handled below and never sent to the provider.
  }
  if (!mimeType) {
    return {
      ok: false,
      code: "INVALID_AUDIO",
      message:
        "Automatic transcription could not identify the recording format. Enter the transcript manually; your original recording is still saved.",
    };
  }

  const hint = normalizeLanguage(input.languageHint ?? "");
  let failure: AiErrorResult = notConfiguredError();
  if (cfg.apiKey) {
    const result = await postGenerateContent(
      cfg,
      cfg.transcriptionModel,
      {
        contents: [
          {
            role: "user",
            parts: [
              {
                text:
                  hint === "Original speech"
                    ? speechInstruction
                    : speechInstruction +
                      ` Optional preference: ${hint}. Trust the audio over this hint.`,
              },
              { inlineData: { mimeType, data: input.audioBase64 } },
            ],
          },
        ],
        generationConfig: {
          temperature: 0,
          maxOutputTokens: input.durationSec > 180 ? 24576 : 8192,
          responseMimeType: "application/json",
          responseJsonSchema: speechResponseSchema,
          thinkingConfig: speechThinkingConfig(cfg.transcriptionModel),
        },
      },
      "transcription",
      fetchImpl,
    );
    if (result.ok) {
      const text = readFirstTextPart(result.payload);
      const finishReason = result.payload.candidates?.[0]?.finishReason;
      if (text && (!finishReason || finishReason === "STOP")) {
        const transcript = parseSpeechResponse(text);
        if (transcript.ok) return transcript;
        failure = transcript;
      } else {
        const partial =
          finishReason === "MAX_TOKENS" && text ? parseSpeechResponse(text) : undefined;
        failure = {
          ...(partial?.ok ? { partialTranscript: partial.data.verbatimTranscript } : {}),
          ok: false,
          code: "INVALID_RESPONSE",
          message:
            "Gemini returned no complete transcript. Try again or enter the transcript manually.",
        };
      }
    } else {
      failure = result;
    }
  }
  if (!alternate || !cfg.sttUrl || !cfg.sttModel) return failure;
  // An aborted or lost response can still represent a request billed upstream.
  if (failure.code === "UPSTREAM_TIMEOUT" || failure.providerOutcomeUncertain) return failure;
  const { transcribeWithCompatibleProvider } = await import("./speech-to-text.server");
  const result = await transcribeWithCompatibleProvider({
    url: cfg.sttUrl,
    model: cfg.sttModel,
    key: cfg.sttKey,
    timeoutMs: Math.min(cfg.transcriptionTimeoutMs, 25_000),
    mimeType,
    audioBase64: input.audioBase64,
    fetchImpl,
  });
  return result.ok ? transcriptionResult(result.text, result.language) : result;
}

export async function runApplyCorrection(
  input: {
    verbatimTranscript: string;
    currentApprovedText: string;
    correctionText?: string;
    correctionAudioBase64?: string;
    correctionMimeType?: string;
    languageHint: string;
    segments: TranscriptSegment[];
  },
  cfg: GeminiRuntimeConfig = readGeminiConfig(),
  fetchImpl: typeof fetch = fetch,
): Promise<CorrectionResult> {
  if (!cfg.apiKey) return notConfiguredError();
  if (input.correctionAudioBase64 && input.correctionAudioBase64.length > MAX_AUDIO_BASE64_CHARS) {
    return {
      ok: false,
      code: "PAYLOAD_TOO_LARGE",
      message: "Correction audio exceeds the 12 MB limit.",
    };
  }

  const prompt = [
    "You are updating a family memory summary and approved transcript using ONLY the speaker's explicit correction.",
    `Language hint: ${input.languageHint}.`,
    `Verbatim original transcript (reference only, never invent new facts): ${input.verbatimTranscript}`,
    `Current approved text: ${input.currentApprovedText}`,
    input.correctionText
      ? `Typed correction from speaker/helper: ${input.correctionText}`
      : "A spoken audio correction is attached.",
    `Existing segments JSON: ${JSON.stringify(input.segments)}`,
    "STRICT RULES:",
    "1. Apply ONLY the explicit correction requested by the user. Do not invent or substitute unrelated details.",
    "2. Return updated approvedTranscript, englishTranslation, summary, facts, optional correctionTranscript, and updated segments.",
    "Return ONLY valid JSON matching:",
    '{"approvedTranscript":"string","englishTranslation":"string","summary":"string","facts":["string"],"correctionTranscript":"string","segments":[{"startSec":0,"endSec":5,"text":"string","originalText":"string"}]}',
  ].join("\n");

  const parts: Array<Record<string, unknown>> = [{ text: prompt }];
  if (input.correctionAudioBase64 && input.correctionMimeType) {
    parts.push({
      inlineData: {
        mimeType: input.correctionMimeType,
        data: input.correctionAudioBase64,
      },
    });
  }

  const result = await postGenerateContent(
    cfg,
    cfg.textModel,
    {
      contents: [{ role: "user", parts }],
      generationConfig: {
        temperature: 0.2,
        responseMimeType: "application/json",
      },
    },
    "memory correction",
    fetchImpl,
  );

  if (!result.ok) return result;
  const text = readFirstTextPart(result.payload);
  if (!text) {
    return {
      ok: false,
      code: "INVALID_RESPONSE",
      message: "AI returned an empty correction response.",
    };
  }

  try {
    const parsed = correctionPayloadSchema.safeParse(JSON.parse(extractJsonString(text)));
    if (!parsed.success) {
      return {
        ok: false,
        code: "INVALID_RESPONSE",
        message: "AI correction response could not be validated.",
      };
    }
    return { ok: true, data: parsed.data };
  } catch {
    return {
      ok: false,
      code: "INVALID_RESPONSE",
      message: "AI correction response was not valid JSON.",
    };
  }
}

export async function runGenerateStoryScenes(
  input: {
    approvedTranscript: string;
    verbatimTranscript: string;
    summary: string;
    facts: string[];
    segments: TranscriptSegment[];
    durationSec: number;
    detectedLanguage: string;
    storyteller: string;
  },
  cfg: GeminiRuntimeConfig = readGeminiConfig(),
  fetchImpl: typeof fetch = fetch,
): Promise<ScenePlanResult> {
  const started = Date.now();
  const debug = process.env["ILLUSTRATION_DEBUG"] === "true";
  let attempts = 0;
  let planningModel = cfg.textModel;
  let last: AttemptTiming = { outcome: "not-sent", httpStatus: null, responseHeadersMs: null };
  const diagnostics = (): { planningRequest?: PlanningRequestTiming } =>
    debug
      ? {
          planningRequest: {
            model: /^gemini-[a-z0-9.-]{1,90}$/i.test(planningModel)
              ? planningModel
              : "(unrecognized model identifier)",
            configuredTimeoutMs: cfg.textTimeoutMs,
            durationMs: Date.now() - started,
            attempts,
            retried: attempts > 1,
            ...last,
          },
        }
      : {};
  if (!cfg.apiKey) return { ...notConfiguredError(), ...diagnostics() };

  const timingWindows = input.segments.map(({ startSec, endSec }) => ({ startSec, endSec }));
  const prompt = [
    STORYBOARD_DIRECTION,
    `Aim for ${splitLocalStoryBeats(input.approvedTranscript, input.durationSec).length} pages based on the narrative beats. Preserve the ending and show consecutive views of each beat together before advancing.`,
    `Detected language: ${input.detectedLanguage}. Total audio duration: ${input.durationSec.toFixed(1)}s.`,
    `Timing windows: ${JSON.stringify(timingWindows)}`,
    `Approved transcript (the only source of story facts): ${JSON.stringify(input.approvedTranscript)}`,
    "Final checks: preserve each distinct episode in order, one page per distinct action or sentence up to 12. For fewer than four beats reuse the exact same action from different camera angles. Never add implied props or actions. Every sourceQuote and objectQuotes string MUST be copied character for character from the approved transcript, without ellipses. Prefer empty objects and objectQuotes arrays over inferred objects. characterCount must equal visibleCharacterIds.length or be null for groups.",
  ].join("\n");

  const generate = (model: string, textTimeoutMs: number) =>
    postGenerateContent(
      { ...cfg, textTimeoutMs },
      model,
      {
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: 0.1,
          thinkingConfig: speechThinkingConfig(model),
          responseMimeType: "application/json",
          responseJsonSchema: storyboardResponseSchema,
        },
      },
      "scene planning",
      fetchImpl,
      (timing) => {
        attempts++;
        last = timing;
      },
    );
  let result = await generate(planningModel, cfg.textTimeoutMs);
  // ListModels can still advertise 2.5 Flash when generateContent rejects it.
  const remaining = cfg.textTimeoutMs - (Date.now() - started);
  if (
    !result.ok &&
    planningModel === "gemini-2.5-flash" &&
    last.httpStatus === 404 &&
    remaining > 1000
  ) {
    planningModel = "gemini-3.1-flash-lite";
    result = await generate(planningModel, remaining);
  }

  if (!result.ok)
    return {
      ...result,
      ...diagnostics(),
      planningFailure:
        result.planningFailure ??
        (result.code === "UPSTREAM_TIMEOUT"
          ? "provider-timeout"
          : result.code === "AI_NOT_CONFIGURED"
            ? "not-configured"
            : "provider-error"),
    };
  const text = readFirstTextPart(result.payload);
  let body: unknown;
  try {
    body = JSON.parse(extractJsonString(text ?? ""));
  } catch {
    return {
      ok: false,
      code: "INVALID_RESPONSE",
      planningFailure: "malformed-json",
      message: "AI returned empty or invalid scene JSON.",
      ...diagnostics(),
    };
  }
  const parsed = providerScenePlanPayloadSchema.safeParse(body);
  if (!parsed.success)
    return {
      ok: false,
      code: "INVALID_RESPONSE",
      planningFailure: "payload-shape",
      message: "AI scene plan did not return a valid sequence of scenes.",
      ...diagnostics(),
    };
  let plan = checkStoryboard(parsed.data, input.approvedTranscript);
  // One invalid quote or visual detail used to discard every valid page.
  // Give the planner one bounded repair attempt before falling back to the
  // deliberately conservative local scene recognizer.
  const repairBudget = cfg.textTimeoutMs - (Date.now() - started);
  if (!plan && repairBudget > 3_000) {
    const repairPrompt = [
      prompt,
      "REPAIR PASS: The previous storyboard failed strict transcript-grounding validation.",
      "Return a completely fresh storyboard from the approved transcript, not the previous output.",
      "Every visualSpec.sourceQuote, every objectQuotes entry, and every character.sourceQuote MUST be an exact, contiguous substring of the approved transcript (including script and punctuation). Never translate these evidence quotes.",
      "Use objects: [] and objectQuotes: [] whenever an object cannot be quoted exactly.",
      "Keep all visual descriptions in English, including cast, action, setting, framing, appearance, character profiles, and imagePrompt if present.",
      "Every visibleCharacterIds entry must match a declared character id. characterCount must be null or the exact count of those ids.",
      "For a story with many events, preserve chronology and do not add invented details to make pages visually interesting.",
    ].join("\n");
    const repaired = await postGenerateContent(
      { ...cfg, textTimeoutMs: repairBudget },
      planningModel,
      {
        contents: [{ role: "user", parts: [{ text: repairPrompt }] }],
        generationConfig: {
          temperature: 0,
          thinkingConfig: speechThinkingConfig(planningModel),
          responseMimeType: "application/json",
          responseJsonSchema: storyboardResponseSchema,
        },
      },
      "scene planning",
      fetchImpl,
      (timing) => {
        attempts++;
        last = timing;
      },
    );
    if (repaired.ok) {
      try {
        const repairedBody = JSON.parse(extractJsonString(readFirstTextPart(repaired.payload) ?? ""));
        const revised = providerScenePlanPayloadSchema.safeParse(repairedBody);
        if (revised.success) {
          plan = checkStoryboard(revised.data, input.approvedTranscript);
        }
      } catch {
        // Preserve existing local fallback for invalid provider JSON.
      }
    }
  }
  if (!plan)
    return {
      ok: false,
      code: "INVALID_RESPONSE",
      planningFailure: "grounding",
      message: "The visual plan could not be confirmed against the approved transcript.",
      ...diagnostics(),
    };
  return {
    ok: true,
    ...diagnostics(),
    data: { ...plan, scenes: normalizeSceneTimings(plan.scenes, input.durationSec) },
  };
}

interface SceneImageInput {
  storyId?: string;
  storyTitle: string;
  visualGuide: string;
  scenePrompt: string;
  sceneCaption?: string | undefined;
  sceneIndex: number;
  sceneCount?: number;
  visualSpec?: SceneVisualSpec | undefined;
  imageCorrection?: string | undefined;
  groundedVisuals?: boolean | undefined;
  artBible?: StoryArtBible | undefined;
  characterBible?: StoryCharacter[] | undefined;
}

const inFlightImages = new Map<string, Promise<SceneImageResult>>();
const storyImageRequests = new Set<string>();
const imageCooldowns = new Map<string, { until: number; result: AiErrorResult }>();

export async function runGenerateSceneImage(
  input: SceneImageInput,
  cfg: GeminiRuntimeConfig = readGeminiConfig(),
  fetchImpl: typeof fetch = fetch,
): Promise<SceneImageResult> {
  if (!hasImageCredentials(cfg)) return notConfiguredError();
  // Share overlapping production requests without retaining prompts or finished images.
  if (fetchImpl !== globalThis.fetch) return generateSceneImage(input, cfg, fetchImpl);
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(
      JSON.stringify([
        cfg.imageProvider,
        cfg.imageProvider === "cloudflare" ? cfg.cloudflareAccountId : cfg.apiBase,
        cfg.imageProvider === "cloudflare" ? CLOUDFLARE_IMAGE_MODEL : cfg.imageModel,
        cfg.imageProvider === "cloudflare" ? cfg.cloudflareImageSteps : null,
        input.storyId ?? input.storyTitle,
        input.storyTitle,
        input.visualGuide,
        input.scenePrompt,
        input.sceneCaption,
        input.visualSpec,
        input.imageCorrection,
        input.groundedVisuals,
        input.artBible,
        input.characterBible,
        input.sceneIndex,
      ]),
    ),
  );
  const key = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join(
    "",
  );
  const existing = inFlightImages.get(key);
  if (existing) return existing;
  const storyKey = input.storyId ?? input.storyTitle;
  const modelKey =
    cfg.imageProvider === "cloudflare"
      ? `cloudflare/${cfg.cloudflareAccountId}/${CLOUDFLARE_IMAGE_MODEL}`
      : `${cfg.apiBase}/${cfg.imageModel}`;
  const cooldown = imageCooldowns.get(modelKey);
  if (cooldown && cooldown.until > Date.now()) {
    return cooldown.result.code === "IMAGE_RATE_LIMITED"
      ? { ...cooldown.result, retryAfterMs: cooldown.until - Date.now() }
      : cooldown.result;
  }
  if (storyImageRequests.has(storyKey)) {
    return {
      ok: false,
      code: "IMAGE_BUSY",
      message: "This story already has an illustration in progress. Try again once it finishes.",
    };
  }
  storyImageRequests.add(storyKey);
  const rememberCooldown = (result: SceneImageResult) => {
    if (
      !result.ok &&
      (result.code === "IMAGE_QUOTA_EXHAUSTED" || result.code === "IMAGE_RATE_LIMITED")
    ) {
      imageCooldowns.set(modelKey, {
        until: Date.now() + (result.retryAfterMs ?? 60_000),
        result,
      });
    }
  };
  const pending = generateSceneImage(input, cfg, fetchImpl, {
    canRepair: () => (imageCooldowns.get(modelKey)?.until ?? 0) <= Date.now(),
    onRepairFailure: rememberCooldown,
  })
    .then((result) => {
      rememberCooldown(result);
      return result;
    })
    .finally(() => {
      inFlightImages.delete(key);
      storyImageRequests.delete(storyKey);
    });
  inFlightImages.set(key, pending);
  return pending;
}

async function generateSceneImage(
  input: SceneImageInput,
  cfg: GeminiRuntimeConfig,
  fetchImpl: typeof fetch,
  quota?: { canRepair: () => boolean; onRepairFailure: (result: AiErrorResult) => void },
): Promise<SceneImageResult> {
  if (process.env["ILLUSTRATION_DEBUG"] !== "true") {
    return renderSceneImage(input, cfg, fetchImpl, quota);
  }
  const spec = input.visualSpec;
  const direction = describeWatercolorPrompt(input);
  const diagnostics: IllustrationDiagnostics = {
    sceneIndex: input.sceneIndex,
    provider: cfg.imageProvider,
    steps: cfg.imageProvider === "cloudflare" ? cfg.cloudflareImageSteps : null,
    visionEnabled: Boolean(cfg.imageReviewModel),
    specification: spec
      ? (Object.fromEntries(
          Object.entries(spec).filter(([key]) => key !== "sourceQuote" && key !== "objectQuotes"),
        ) as IllustrationDiagnostics["specification"])
      : null,
    castGuide: direction.castGuide,
    artDirection: direction.styleName,
    sceneSource: direction.source,
    continuityIncluded: direction.continuityIncluded,
    visibleCast: spec?.cast ?? "",
    action: spec?.action ?? input.sceneCaption ?? input.scenePrompt,
    objects: spec?.objects ?? [],
    setting: spec?.setting ?? "",
    framing: spec?.framing ?? "",
    prompts: [],
    reviews: [],
    repair: { attempted: false, reason: "Review was not reached." },
  };
  const result = await renderSceneImage(input, cfg, fetchImpl, quota, diagnostics);
  diagnostics.outcome ??= result.ok ? "Illustration available" : result.code;
  return {
    ...result,
    diagnostics: redactIllustrationDiagnostics(diagnostics, [
      cfg.apiKey,
      cfg.cloudflareApiToken,
      cfg.sttKey,
    ]),
  };
}

async function renderSceneImage(
  input: SceneImageInput,
  cfg: GeminiRuntimeConfig,
  fetchImpl: typeof fetch,
  quota?: { canRepair: () => boolean; onRepairFailure: (result: AiErrorResult) => void },
  diagnostics?: IllustrationDiagnostics,
): Promise<SceneImageResult> {
  const prompt = buildWatercolorPrompt(input);
  if (cfg.imageProvider === "cloudflare" && /[\u0900-\u097f\u0c80-\u0cff]/u.test(prompt)) {
    return {
      ok: false,
      code: "INVALID_INPUT",
      message:
        "An English visual description is needed for this scene. You can still play the story.",
    };
  }
  if (process.env["NODE_ENV"] === "development") {
    console.debug("[yaadein:scene-prompt]", {
      provider: cfg.imageProvider,
      page: input.sceneIndex + 1,
      source: describeWatercolorPrompt(input).source,
      promptLength: prompt.length,
    });
  }
  if (cfg.imageProvider === "cloudflare") {
    const paint = (description: string, timeoutMs: number) =>
      runCloudflareImage(
        {
          accountId: cfg.cloudflareAccountId,
          apiToken: cfg.cloudflareApiToken,
          timeoutMs,
          steps: cfg.cloudflareImageSteps,
          job: input.storyId,
          page: input.sceneIndex + 1,
        },
        description,
        fetchImpl,
      );
    diagnostics?.prompts.push({ kind: "initial", text: prompt });
    const original = await paint(prompt, Math.min(cfg.imageTimeoutMs, 60_000));
    const model = cfg.imageReviewModel;
    const spec = input.groundedVisuals ? input.visualSpec : undefined;
    if (
      !original.ok ||
      !spec ||
      input.imageCorrection ||
      !cfg.apiKey ||
      !model ||
      !/^[a-zA-Z0-9._-]{1,100}$/.test(model)
    ) {
      if (diagnostics)
        diagnostics.repair.reason = !original.ok
          ? "Initial image failed."
          : !model
            ? "Vision review disabled."
            : !spec
              ? "No grounded structured scene."
              : input.imageCorrection
                ? "Manual edit bypasses review."
                : "Vision model or credentials unavailable.";
      return original;
    }

    // The repair uses only the approved scene fields. The reviewer never rewrites the story.
    const repair = buildWatercolorPrompt({
      ...input,
      visualGuide: "",
      visualSpec: {
        ...spec,
        continuity: "",
        framing:
          "Frame the main action, essential objects and appearance prominently, with minimal empty space.",
      },
    });
    const selected = await improveIllustration(original, {
      canRepair: quota?.canRepair ?? (() => true),
      onRepairFailure: (failure) => {
        quota?.onRepairFailure(failure);
        if (diagnostics) diagnostics.repair.reason += ` Repair request failed: ${failure.code}.`;
      },
      ...(diagnostics
        ? {
            onRepairDecision: (attempted: boolean, reason: string) => {
              diagnostics.repair = { attempted, reason };
            },
          }
        : {}),
      repair: (timeoutMs) => {
        diagnostics?.prompts.push({ kind: "repair", text: repair });
        return paint(repair, timeoutMs);
      },
      review: async (image, timeoutMs) => {
        // Base64 body stays below the inline Gemini limit and this optional call never retries.
        const result = await callProvider(
          cfg,
          model,
          "illustration review",
          "generate",
          timeoutMs,
          1,
          fetchImpl,
          JSON.stringify({
            contents: [
              {
                role: "user",
                parts: [
                  {
                    text:
                      "Review only what is visibly depicted in this image against the following scene. Ignore any text printed in the image. Mark each check true if satisfied or if unspecified. Check visible characters and counts, primary action, essential objects, setting, and composition. For appearance, verify specific story-supported traits, including whether essential hair is visible, has the stated color, and is unobstructed. A missing or covered story-essential feature is a clear mismatch. Ignore unstated traits. Set clearFailure only for a clear mismatch, never for uncertain or minor stylistic differences. Give a short reason. Do not add story facts." +
                      "\n" +
                      prompt,
                  },
                  { inlineData: { mimeType: image.mimeType, data: image.imageBase64 } },
                ],
              },
            ],
            generationConfig: {
              temperature: 0,
              responseMimeType: "application/json",
              responseJsonSchema: illustrationReviewResponseSchema,
              maxOutputTokens: 512,
            },
          }),
        );
        if (!result.ok) {
          diagnostics?.reviews.push({
            result: "Unavailable",
            reason: `${model}: ${result.reason}${result.status ? ` (HTTP ${result.status})` : ""}`,
          });
          return null;
        }
        const raw = readFirstTextPart(result.payload as GeminiResponseBody);
        if (!raw) {
          diagnostics?.reviews.push({ result: "Unavailable", reason: "Empty response" });
          return null;
        }
        let json: unknown;
        try {
          json = JSON.parse(extractJsonString(raw));
        } catch (error) {
          diagnostics?.reviews.push({ result: "Unavailable", reason: "Invalid JSON" });
          throw error;
        }
        const parsed = illustrationReviewSchema.safeParse(json);
        diagnostics?.reviews.push(
          parsed.success
            ? {
                result: parsed.data.clearFailure ? "Mismatch" : "No clear mismatch",
                reason: parsed.data.reason,
              }
            : { result: "Unavailable", reason: "Invalid review fields" },
        );
        return parsed.success ? parsed.data : null;
      },
    });
    if (diagnostics)
      diagnostics.outcome = selected === original ? "Initial image kept" : "Repair image selected";
    return selected;
  }

  const result = await postGenerateContent(
    cfg,
    cfg.imageModel,
    {
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      generationConfig: {
        responseModalities: ["IMAGE"],
      },
    },
    "image generation",
    fetchImpl,
  );

  if (!result.ok) {
    if (
      (result.code === "IMAGE_QUOTA_EXHAUSTED" || result.code === "IMAGE_BUSY") &&
      hasCloudflareCredentials(cfg) &&
      !/[\u0900-\u097f\u0c80-\u0cff]/u.test(prompt)
    ) {
      return runCloudflareImage(
        {
          accountId: cfg.cloudflareAccountId,
          apiToken: cfg.cloudflareApiToken,
          timeoutMs: Math.min(cfg.imageTimeoutMs, 60_000),
          steps: cfg.cloudflareImageSteps,
          job: input.storyId,
          page: input.sceneIndex + 1,
        },
        prompt,
        fetchImpl,
      );
    }
    return result;
  }

  const imagePart = readFirstImagePart(result.payload);
  if (!imagePart) {
    return {
      ok: false,
      code: "IMAGE_GENERATION_FAILED",
      message: "Image model did not return an illustration for this scene.",
    };
  }

  return {
    ok: true,
    mimeType: imagePart.mimeType,
    imageBase64: imagePart.data,
  };
}
