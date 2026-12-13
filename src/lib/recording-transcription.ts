import { encodeRecordingForTranscription } from "./audio-utils";
import { MAX_AUDIO_BYTES, type TranscribeResult } from "./gemini-types";
import { getTranscriptForReview, withinDeadline } from "./storybook-pipeline";
import { transcriptionResult } from "./speech-response";
import { MAX_TRANSCRIPT_LENGTH } from "./transcript-review";

const RATE = 16000;
const WINDOW = 300 * RATE;
const OVERLAP = RATE;
export const MAX_UPLOAD_BYTES = 128 * 1024 * 1024;
export const MAX_TRANSCRIPTION_SECONDS = 1800;

type Request = (data: {
  audioBase64: string;
  mimeType: string;
  durationSec: number;
}) => Promise<TranscribeResult>;

function wav(samples: Float32Array) {
  const bytes = new Uint8Array(44 + samples.length * 2);
  const view = new DataView(bytes.buffer);
  for (const [offset, label] of [
    [0, "RIFF"],
    [8, "WAVEfmt "],
    [36, "data"],
  ] as const)
    bytes.set(new TextEncoder().encode(label), offset);
  view.setUint32(4, bytes.length - 8, true);
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, RATE, true);
  view.setUint32(28, RATE * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  view.setUint32(40, bytes.length - 44, true);
  samples.forEach((v, i) =>
    view.setInt16(44 + 2 * i, Math.round(Math.min(1, Math.max(-1, v)) * 32767), true),
  );
  return new Blob([bytes], { type: "audio/wav" });
}

// Only the provider copy is decoded. The saved Blob is never replaced.
async function decodeCopy(blob: Blob) {
  const context = new OfflineAudioContext(1, 1, RATE);
  const audio = await context.decodeAudioData(await blob.arrayBuffer());
  const mono = audio.getChannelData(0);
  for (let channel = 1; channel < audio.numberOfChannels; channel++) {
    const other = audio.getChannelData(channel);
    for (let i = 0; i < mono.length; i++) mono[i] = mono[i]! + other[i]!;
  }
  if (audio.numberOfChannels > 1)
    for (let i = 0; i < mono.length; i++) mono[i] = mono[i]! / audio.numberOfChannels;
  return mono;
}

// Limit runs that would encode as digital zero to one second. Never gate
// audible samples, and keep chunk boundaries on the original timeline.
function compactSilence(samples: Float32Array) {
  let silent = 0;
  let output: Float32Array | undefined;
  let written = 0;
  for (let i = 0; i < samples.length; i++) {
    const sample = samples[i]!;
    silent = Math.abs(sample) < 1 / 65534 ? silent + 1 : 0;
    if (silent > RATE) {
      if (!output) {
        output = new Float32Array(samples.length);
        output.set(samples.subarray(0, i));
      }
      continue;
    }
    if (output) output[written] = sample;
    written++;
  }
  return output?.subarray(0, written) ?? samples;
}

export function* speechWindows(samples: Float32Array) {
  // Prefer a gap in the last ten seconds. Otherwise include one second of
  // shared speech to avoid clipping a word at a hard boundary.
  let overlap = false;
  for (let start = 0; start < samples.length;) {
    // A large stereo upload may fit in one request after conversion to mono.
    let end =
      (samples.length - start) * 2 + 44 <= MAX_AUDIO_BYTES ? samples.length : start + WINDOW;
    let next = end;
    if (end < samples.length) {
      next = end - OVERLAP;
      let quiet = 0;
      for (let i = end - 1; i >= end - 10 * RATE; i--) {
        quiet = Math.abs(samples[i]!) < 0.0001 ? quiet + 1 : 0;
        if (quiet >= RATE / 4) {
          end = next = i + Math.floor(quiet / 2);
          break;
        }
      }
    }
    const part = compactSilence(samples.subarray(start, end));
    if (part.some((v) => Math.abs(v) > 1 / 65534))
      yield { blob: wav(part), durationSec: part.length / RATE, overlap };
    overlap = next < end;
    start = next;
  }
}

export function mergeSpeech(previous: string, next: string, overlap: boolean) {
  if (!previous) return next;
  if (!overlap) return previous + " " + next;
  const left = previous.split(/\s+/);
  const right = next.split(/\s+/);
  const key = (word: string) => word.normalize().toLowerCase().replace(/\p{P}/gu, "");
  for (let n = Math.min(12, left.length, right.length); n > 0; n--) {
    if (
      right
        .slice(0, n)
        .every((word, i) => key(word) && key(word) === key(left[left.length - n + i]!))
    )
      return [previous, ...right.slice(n)].join(" ");
  }
  return previous + " " + next;
}

export async function transcribeRecording(
  draft: { audioBlob: Blob; durationSec: number },
  request: Request,
  timeout: number | undefined,
  cancelled: () => boolean,
) {
  const { audioBlob, durationSec } = draft;
  let transcript = "";
  const languages = new Set<string>();
  const manual = (code: string) => ({ mode: "manual" as const, code, partial: transcript });
  if (!audioBlob.size || !Number.isFinite(durationSec) || durationSec < 0.1)
    return manual("INVALID_AUDIO");
  if (durationSec > MAX_TRANSCRIPTION_SECONDS || audioBlob.size > MAX_UPLOAD_BYTES)
    return manual("PAYLOAD_TOO_LARGE");
  try {
    let parts: Iterable<{ blob: Blob; durationSec: number; overlap: boolean }> = [
      { blob: audioBlob, durationSec, overlap: false },
    ];
    if (audioBlob.size > MAX_AUDIO_BYTES) {
      parts = speechWindows(await withinDeadline(decodeCopy(audioBlob), 60000));
    } else if (
      durationSec >= 40 &&
      durationSec <= 300 &&
      typeof OfflineAudioContext !== "undefined"
    ) {
      // Avoid long stretches of silence in sparse recordings. Keep the
      // original compressed transport when decoding offers no benefit.
      const copy = await withinDeadline(decodeCopy(audioBlob), 15000).catch(() => undefined);
      if (copy && copy.length <= 300 * RATE) {
        const compact = compactSilence(copy);
        if (!compact.some((v) => Math.abs(v) > 1 / 65534)) return manual("INVALID_RESPONSE");
        if (compact.length < copy.length - RATE)
          parts = [{ blob: wav(compact), durationSec: compact.length / RATE, overlap: false }];
      }
    }
    for (const part of parts) {
      if (cancelled()) return manual("CANCELLED");
      const encoded = await withinDeadline(encodeRecordingForTranscription(part.blob), 15000);
      if (cancelled()) return manual("CANCELLED");
      const review = await getTranscriptForReview(
        Promise.resolve().then(() => request({ ...encoded, durationSec: part.durationSec })),
        timeout,
      );
      if (review.mode === "manual") {
        if (review.partial) transcript = mergeSpeech(transcript, review.partial, part.overlap);
        return manual(review.code ?? "UPSTREAM_ERROR");
      }
      if (!review.result.ok) return manual(review.result.code);
      const { detectedLanguage, verbatimTranscript } = review.result.data;
      transcript = mergeSpeech(transcript, verbatimTranscript, part.overlap);
      if (transcript.length > MAX_TRANSCRIPT_LENGTH) return manual("TRANSCRIPT_TOO_LONG");
      if (detectedLanguage !== "Original speech") languages.add(detectedLanguage);
    }
  } catch {
    return manual("INVALID_AUDIO");
  }
  const language =
    languages.size > 1 ? "Mixed languages" : ([...languages][0] ?? "Original speech");
  const result = transcriptionResult(transcript, language);
  return result.ok ? { mode: "automatic" as const, result } : manual(result.code);
}
