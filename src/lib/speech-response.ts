import {
  transcriptionPayloadSchema,
  type AiErrorCode,
  type TranscribeResult,
} from "./gemini-types";
import { storyLanguage } from "./story-language";
import { prepareTranscriptReview } from "./transcript-review";

export function speechErrorCode(status: number | null): AiErrorCode {
  if (status === 401 || status === 403) return "TRANSCRIPTION_ACCESS_DENIED";
  if (status === 404) return "TRANSCRIPTION_MODEL_UNAVAILABLE";
  if (status === 400) return "TRANSCRIPTION_REJECTED";
  if (status === 429) return "TRANSCRIPTION_RATE_LIMITED";
  if (status && status >= 500) return "TRANSCRIPTION_UNAVAILABLE";
  if (status && status >= 200 && status < 300) return "INVALID_RESPONSE";
  return "UPSTREAM_ERROR";
}

export const speechInstruction = [
  "Identify the language actually spoken from the audio. Return its English name, Mixed languages for code switching, or Unknown if uncertain.",
  "Transcribe the primary speaker verbatim in the original scripts, including English, Hindi, Kannada, Tamil, Telugu and other languages.",
  "Listen across the entire clip before deciding, especially for short South Indian phrases. Use Devanagari for Hindi, Kannada script for Kannada, Tamil script for Tamil, Telugu script for Telugu and Latin for English. Do not romanize regional speech. Keep each language in its own script when speakers switch.",
  "Preserve names, regional words, repetitions and language switches. Never translate, summarize or add commentary.",
  "Listen through the entire recording including long pauses and quiet speech. Ignore fan noise, traffic, hiss and background voices. Silence produces no words.",
  "Use [unclear] only for unintelligible speech. Never guess missing words. Return an empty transcript if there is no intelligible speech.",
].join(" ");

export const speechResponseSchema = {
  type: "object",
  properties: { detectedLanguage: { type: "string" }, verbatimTranscript: { type: "string" } },
  required: ["detectedLanguage", "verbatimTranscript"],
};

const invalid = {
  ok: false,
  code: "INVALID_RESPONSE",
  message: "No complete speech transcript was returned. Listen again or enter your words manually.",
} as const;

export function transcriptionResult(text: string, language: string): TranscribeResult {
  const review = prepareTranscriptReview(text);
  const words = text.replace(/\[(?:no speech|silence|unclear|noise|inaudible|music)\]/gi, "");
  if (!review || !/[\p{L}\p{N}]/u.test(words)) return invalid;
  return {
    ok: true,
    data: transcriptionPayloadSchema.parse({
      ...review,
      detectedLanguage: storyLanguage(words, language),
    }),
  };
}

export function parseSpeechResponse(raw: string): TranscribeResult {
  const text = raw.trim().replace(/^```(?:json)?\s*|\s*```$/gi, "");
  if (/^(?:null|undefined|true|false|no speech|silence|inaudible|unclear)$/i.test(text))
    return invalid;
  // Older responses may contain just the spoken words.
  if (!/^[{"]|^\[\s*[{"]/.test(text)) return transcriptionResult(text, "");
  try {
    const value = JSON.parse(text);
    if (typeof value === "string") return transcriptionResult(value, "");
    const transcript = value?.verbatimTranscript ?? value?.transcript;
    const language = value?.detectedLanguage ?? value?.language;
    return typeof transcript === "string"
      ? transcriptionResult(transcript, typeof language === "string" ? language : "")
      : invalid;
  } catch {
    return invalid;
  }
}
