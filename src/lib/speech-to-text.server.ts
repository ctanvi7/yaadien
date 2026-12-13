import { speechErrorCode } from "./speech-response";
import type { AiErrorResult } from "./gemini-types";

export async function transcribeWithCompatibleProvider(input: {
  url: string;
  model: string;
  key: string | undefined;
  timeoutMs: number;
  mimeType: string;
  audioBase64: string;
  fetchImpl: typeof fetch;
}): Promise<{ ok: true; text: string; language: string } | AiErrorResult> {
  const start = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), input.timeoutMs);
  let status: number | null = null;
  let outcome = "FAILED";
  try {
    const url = new URL(input.url);
    if (url.protocol !== "https:" && !(url.protocol === "http:" && !input.key)) {
      throw new Error("Invalid speech provider URL");
    }
    const extensions: Record<string, string> = {
      "audio/wav": "wav",
      "audio/webm": "webm",
      "audio/m4a": "m4a",
      "audio/ogg": "ogg",
      "audio/flac": "flac",
      "audio/mpeg": "mp3",
    };
    const extension = extensions[input.mimeType];
    if (!extension) throw new Error("Unsupported provider format");
    const bytes = Uint8Array.from(atob(input.audioBase64), (char) => char.charCodeAt(0));
    const form = new FormData();
    form.set("file", new Blob([bytes], { type: input.mimeType }), `recording.${extension}`);
    form.set("model", input.model);
    form.set("response_format", "json");
    const response = await input.fetchImpl(url, {
      method: "POST",
      body: form,
      signal: controller.signal,
      redirect: "error",
      ...(input.key ? { headers: { Authorization: `Bearer ${input.key}` } } : {}),
    });
    status = response.status;
    if (response.ok) {
      const payload = (await response.json()) as { text?: unknown; language?: unknown };
      if (typeof payload.text === "string" && payload.text.trim()) {
        outcome = "SUCCESS";
        return {
          ok: true,
          text: payload.text,
          language: typeof payload.language === "string" ? payload.language : "",
        };
      }
    }
  } catch {
    if (controller.signal.aborted) outcome = "TIMEOUT";
  } finally {
    clearTimeout(timer);
    console.info("[yaadein:stt]", {
      operation: "transcription",
      durationMs: Date.now() - start,
      httpStatus: status,
      outcome,
    });
  }
  return {
    ok: false,
    code: outcome === "TIMEOUT" ? "UPSTREAM_TIMEOUT" : speechErrorCode(status),
    message: `The configured speech service could not transcribe this recording${status && status >= 400 ? ` (HTTP ${status})` : ""}. Your recording is saved. Enter the transcript manually or try again.`,
  };
}
