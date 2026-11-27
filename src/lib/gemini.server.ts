import {
  MAX_AUDIO_BASE64_CHARS,
  correctionPayloadSchema,
  normalizeSceneTimings,
  scenePlanPayloadSchema,
  transcriptionPayloadSchema,
  type AiErrorResult,
  type AiStatusResult,
  type CorrectionResult,
  type SceneImageResult,
  type ScenePlanResult,
  type TranscribeResult,
  type TranscriptSegment,
} from "./gemini-types";

const DEFAULT_TEXT_MODEL = "gemini-2.5-flash";
const DEFAULT_IMAGE_MODEL = "gemini-2.5-flash-image";
const DEFAULT_API_BASE = "https://generativelanguage.googleapis.com/v1beta";
const TEXT_TIMEOUT_MS = 45_000;
const IMAGE_TIMEOUT_MS = 60_000;

export interface GeminiRuntimeConfig {
  apiKey: string | null;
  textModel: string;
  imageModel: string;
  apiBase: string;
}

export function readGeminiConfig(
  env: Record<string, string | undefined> = process.env,
): GeminiRuntimeConfig {
  const rawKey = env["GEMINI_API_KEY"]?.trim() ?? "";
  const textModel = env["GEMINI_MODEL"]?.trim() || DEFAULT_TEXT_MODEL;
  const imageModel = env["GEMINI_IMAGE_MODEL"]?.trim() || DEFAULT_IMAGE_MODEL;
  const rawBase = env["GEMINI_API_BASE"]?.trim() || DEFAULT_API_BASE;
  const apiBase = /^https?:\/\//i.test(rawBase) ? rawBase.replace(/\/+$/, "") : DEFAULT_API_BASE;

  return {
    apiKey: rawKey.length > 0 ? rawKey : null,
    textModel,
    imageModel,
    apiBase,
  };
}

export function getGeminiStatus(
  env: Record<string, string | undefined> = process.env,
): AiStatusResult {
  const cfg = readGeminiConfig(env);
  return {
    configured: Boolean(cfg.apiKey),
    textModel: cfg.textModel,
    imageModel: cfg.imageModel,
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
    content?: {
      parts?: GeminiCandidatePart[];
    };
  }>;
}

async function postGenerateContent(
  cfg: GeminiRuntimeConfig,
  model: string,
  body: Record<string, unknown>,
  timeoutMs: number,
  fetchImpl: typeof fetch = fetch,
): Promise<{ ok: true; payload: GeminiResponseBody } | AiErrorResult> {
  if (!cfg.apiKey) return notConfiguredError();

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const url = `${cfg.apiBase}/models/${encodeURIComponent(model)}:generateContent`;

  try {
    const res = await fetchImpl(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": cfg.apiKey,
      },
      body: JSON.stringify(body),
      signal: controller.signal,
      redirect: "manual",
    });

    if (res.status >= 300 && res.status < 400) {
      return {
        ok: false,
        code: "UPSTREAM_ERROR",
        message: "Unexpected redirect from AI provider.",
      };
    }

    if (!res.ok) {
      const safeStatus = res.status;
      if (safeStatus === 401 || safeStatus === 403) {
        return { ok: false, code: "UPSTREAM_ERROR", message: "AI provider rejected credentials." };
      }
      if (safeStatus === 429) {
        return {
          ok: false,
          code: "UPSTREAM_ERROR",
          message: "AI provider rate limit reached. Please try again shortly.",
        };
      }
      return {
        ok: false,
        code: "UPSTREAM_ERROR",
        message: `AI provider request failed (status ${safeStatus}).`,
      };
    }

    const payload: unknown = await res.json().catch(() => null);
    if (!payload || typeof payload !== "object") {
      return {
        ok: false,
        code: "INVALID_RESPONSE",
        message: "AI provider returned an unreadable response.",
      };
    }
    return { ok: true, payload: payload as GeminiResponseBody };
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      return {
        ok: false,
        code: "UPSTREAM_TIMEOUT",
        message: "AI request timed out. Please try again.",
      };
    }
    return { ok: false, code: "UPSTREAM_ERROR", message: "Could not reach AI provider." };
  } finally {
    clearTimeout(timer);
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

export async function runTranscribeMemory(
  input: {
    audioBase64: string;
    mimeType: string;
    durationSec: number;
    languageHint: string;
  },
  cfg: GeminiRuntimeConfig = readGeminiConfig(),
  fetchImpl: typeof fetch = fetch,
): Promise<TranscribeResult> {
  if (!cfg.apiKey) return notConfiguredError();
  if (!input.audioBase64 || input.audioBase64.length === 0) {
    return { ok: false, code: "INVALID_AUDIO", message: "Audio payload is empty." };
  }
  if (input.audioBase64.length > MAX_AUDIO_BASE64_CHARS) {
    return {
      ok: false,
      code: "PAYLOAD_TOO_LARGE",
      message: "Audio recording exceeds the 12 MB limit.",
    };
  }

  const prompt = [
    "You are transcribing an elder's personal spoken family memory for Yaadein.",
    `Language hint from user: ${input.languageHint}. Audio duration is approximately ${input.durationSec.toFixed(1)} seconds.`,
    "Speakers often code-switch naturally between Kannada, Hindi, and English (or speak one of them).",
    "STRICT RULES:",
    "1. Preserve the speaker's exact spoken words in verbatimTranscript (keep code-switching faithful; do NOT invent or embellish facts).",
    "2. Provide a faithful englishTranslation (if already English, match the meaning cleanly).",
    "3. Write a warm, concise 1-2 sentence summary grounded ONLY in what was actually said.",
    "4. List 2-6 short factual bullets in facts grounded ONLY in what was actually said.",
    "5. Provide at most ONE optional gentle clarifying question in clarifier if a key detail (person, place, or event) is unclear; otherwise set clarifier to null.",
    "6. Provide chronological timestamped segments (startSec, endSec, text in English, originalText in spoken language) covering the audio when possible.",
    "Return ONLY valid JSON matching:",
    '{"detectedLanguage":"string","verbatimTranscript":"string","englishTranslation":"string","summary":"string","facts":["string"],"clarifier":null,"segments":[{"startSec":0,"endSec":5,"text":"string","originalText":"string"}]}',
  ].join("\n");

  const result = await postGenerateContent(
    cfg,
    cfg.textModel,
    {
      contents: [
        {
          role: "user",
          parts: [
            { text: prompt },
            {
              inlineData: {
                mimeType: input.mimeType,
                data: input.audioBase64,
              },
            },
          ],
        },
      ],
      generationConfig: {
        temperature: 0.2,
        responseMimeType: "application/json",
      },
    },
    TEXT_TIMEOUT_MS,
    fetchImpl,
  );

  if (!result.ok) return result;
  const text = readFirstTextPart(result.payload);
  if (!text) {
    return {
      ok: false,
      code: "INVALID_RESPONSE",
      message: "AI returned an empty transcription response.",
    };
  }

  try {
    const parsed = transcriptionPayloadSchema.safeParse(JSON.parse(extractJsonString(text)));
    if (!parsed.success) {
      return {
        ok: false,
        code: "INVALID_RESPONSE",
        message: "AI transcription response could not be validated.",
      };
    }
    return { ok: true, data: parsed.data };
  } catch {
    return {
      ok: false,
      code: "INVALID_RESPONSE",
      message: "AI transcription response was not valid JSON.",
    };
  }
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
    TEXT_TIMEOUT_MS,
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
  if (!cfg.apiKey) return notConfiguredError();

  const prompt = [
    "Create a 4-scene chronological Indian watercolor storybook plan strictly from the user's APPROVED memory.",
    `Detected language: ${input.detectedLanguage}. Storyteller: ${input.storyteller}. Total audio duration: ${input.durationSec.toFixed(1)}s.`,
    `Approved memory text: ${input.approvedTranscript}`,
    `Summary: ${input.summary}`,
    `Verified facts: ${JSON.stringify(input.facts)}`,
    `Transcript segments: ${JSON.stringify(input.segments)}`,
    "STRICT RULES:",
    "1. Produce EXACTLY 4 chronological scenes (scenes array length MUST be 4) grounded ONLY in the approved memory.",
    "2. Anchor each scene's startSec and endSec chronologically to the transcript segments covering 0 to total duration.",
    "3. Create a shared visualGuide describing consistent character appearance, clothing, age, setting, and warm nostalgic hand-painted Indian watercolor storybook style (aged ivory paper, soft brushwork, delicate ink outlines, no text in images).",
    "4. Each scene needs: id (scene-1..scene-4), caption (warm English subtitle line), originalCaption (natural line in detectedLanguage or code-switched original), startSec, endSec, and imagePrompt (scene-specific action and setting referencing the visualGuide).",
    "Return ONLY valid JSON matching:",
    '{"title":"string","era":"string","tags":["string"],"visualGuide":"string","scenes":[{"id":"scene-1","caption":"string","originalCaption":"string","startSec":0,"endSec":5,"imagePrompt":"string"}]}',
  ].join("\n");

  const result = await postGenerateContent(
    cfg,
    cfg.textModel,
    {
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      generationConfig: {
        temperature: 0.3,
        responseMimeType: "application/json",
      },
    },
    TEXT_TIMEOUT_MS,
    fetchImpl,
  );

  if (!result.ok) return result;
  const text = readFirstTextPart(result.payload);
  if (!text) {
    return { ok: false, code: "INVALID_RESPONSE", message: "AI returned an empty scene plan." };
  }

  try {
    const parsed = scenePlanPayloadSchema.safeParse(JSON.parse(extractJsonString(text)));
    if (!parsed.success) {
      return {
        ok: false,
        code: "INVALID_RESPONSE",
        message: "AI scene plan did not return 4 valid scenes.",
      };
    }
    return {
      ok: true,
      data: {
        ...parsed.data,
        scenes: normalizeSceneTimings(parsed.data.scenes, input.durationSec),
      },
    };
  } catch {
    return { ok: false, code: "INVALID_RESPONSE", message: "AI scene plan was not valid JSON." };
  }
}

export async function runGenerateSceneImage(
  input: {
    storyTitle: string;
    visualGuide: string;
    scenePrompt: string;
    sceneIndex: number;
  },
  cfg: GeminiRuntimeConfig = readGeminiConfig(),
  fetchImpl: typeof fetch = fetch,
): Promise<SceneImageResult> {
  if (!cfg.apiKey) return notConfiguredError();

  const prompt = [
    `Hand-painted nostalgic Indian children's storybook watercolor illustration for "${input.storyTitle}", Scene ${input.sceneIndex + 1} of 4.`,
    `Shared visual guide (keep characters, clothing, and setting consistent): ${input.visualGuide}`,
    `Scene depiction: ${input.scenePrompt}`,
    "Art style: warm aged-ivory paper watercolor wash, gentle hand-drawn pencil outlines, authentic Indian home/village atmosphere, soft golden lighting, no words, no captions, no watermarks, no 3D render.",
  ].join("\n");

  const result = await postGenerateContent(
    cfg,
    cfg.imageModel,
    {
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      generationConfig: {
        responseModalities: ["IMAGE"],
      },
    },
    IMAGE_TIMEOUT_MS,
    fetchImpl,
  );

  if (!result.ok) {
    return result.code === "AI_NOT_CONFIGURED"
      ? result
      : { ok: false, code: "IMAGE_GENERATION_FAILED", message: result.message };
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
