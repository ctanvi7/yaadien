const PREFERRED_MIME_TYPES = [
  "audio/webm;codecs=opus",
  "audio/webm",
  "audio/mp4;codecs=mp4a.40.2",
  "audio/mp4",
  "audio/ogg;codecs=opus",
  "audio/ogg",
] as const;

export function pickSupportedAudioMimeType(): string {
  if (typeof MediaRecorder === "undefined" || typeof MediaRecorder.isTypeSupported !== "function") {
    return "";
  }
  for (const candidate of PREFERRED_MIME_TYPES) {
    if (MediaRecorder.isTypeSupported(candidate)) {
      return candidate;
    }
  }
  return "";
}

export function normalizeAudioMimeType(rawMime: string | undefined, fileName?: string): string {
  const cleaned = (rawMime ?? "").split(";")[0]?.trim().toLowerCase() ?? "";
  if (cleaned.startsWith("audio/")) {
    return cleaned;
  }
  const ext = fileName?.split(".").pop()?.toLowerCase();
  switch (ext) {
    case "mp3":
      return "audio/mpeg";
    case "wav":
      return "audio/wav";
    case "m4a":
    case "mp4":
      return "audio/mp4";
    case "ogg":
    case "oga":
      return "audio/ogg";
    case "flac":
      return "audio/flac";
    case "aac":
      return "audio/aac";
    case "webm":
      return "audio/webm";
    default:
      return "audio/webm";
  }
}

export async function measureAudioDuration(blob: Blob, fallbackSec?: number): Promise<number> {
  if (!blob || blob.size === 0) {
    throw new Error("Audio recording is empty.");
  }

  if (typeof window === "undefined") {
    return Math.max(1, fallbackSec ?? 1);
  }

  const fromAudioEl = await new Promise<number | null>((resolve) => {
    const url = URL.createObjectURL(blob);
    const audio = new Audio();
    audio.preload = "metadata";
    let settled = false;

    const finish = (value: number | null) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      audio.onloadedmetadata = null;
      audio.ondurationchange = null;
      audio.onerror = null;
      audio.src = "";
      URL.revokeObjectURL(url);
      resolve(value);
    };

    const timer = window.setTimeout(() => finish(null), 4000);

    const checkDuration = () => {
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        finish(audio.duration);
      } else if (audio.duration === Infinity) {
        // Chromium MediaRecorder WebM blobs sometimes report Infinity until seeked
        audio.currentTime = 1e6;
      }
    };

    audio.onloadedmetadata = checkDuration;
    audio.ondurationchange = checkDuration;
    audio.onerror = () => finish(null);
    audio.src = url;
  });

  if (fromAudioEl && Number.isFinite(fromAudioEl) && fromAudioEl > 0) {
    return Number(fromAudioEl.toFixed(2));
  }

  // Fallback: Web Audio API decodeAudioData
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (AudioCtx) {
    const ctx = new AudioCtx();
    try {
      const buf = await blob.arrayBuffer();
      const decoded = await ctx.decodeAudioData(buf.slice(0));
      if (Number.isFinite(decoded.duration) && decoded.duration > 0) {
        return Number(decoded.duration.toFixed(2));
      }
    } catch {
      // fall through
    } finally {
      void ctx.close().catch(() => {});
    }
  }

  if (fallbackSec && Number.isFinite(fallbackSec) && fallbackSec > 0) {
    return Number(fallbackSec.toFixed(2));
  }

  throw new Error("Could not decode audio file. Please try another recording or audio format.");
}

export async function blobToBase64(blob: Blob): Promise<string> {
  const buffer = await blob.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

export function base64ToBlob(base64: string, mimeType: string): Blob {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
}
/** Match the container bytes rather than trusting a file name or Blob MIME label. */
export function sniffRecordingMime(bytes: Uint8Array): string | undefined {
  const ascii = (offset: number, value: string) =>
    [...value].every((character, index) => bytes[offset + index] === character.charCodeAt(0));
  if (ascii(0, "RIFF") && ascii(8, "WAVE")) return "audio/wav";
  if (ascii(0, "\u001aEß£")) return "audio/webm";
  if (ascii(0, "OggS")) return "audio/ogg";
  if (ascii(0, "fLaC")) return "audio/flac";
  if (ascii(4, "ftyp")) return "audio/m4a";
  if (ascii(0, "FORM") && (ascii(8, "AIFF") || ascii(8, "AIFC"))) return "audio/aiff";
  if (ascii(0, "ID3") || (bytes[0] === 255 && ((bytes[1] ?? 0) & 230) === 226)) return "audio/mpeg";
  if (bytes[0] === 255 && ((bytes[1] ?? 0) & 246) === 240) return "audio/aac";
  return undefined;
}

export async function encodeRecordingForTranscription(blob: Blob) {
  const mimeType = sniffRecordingMime(new Uint8Array(await blob.slice(0, 32).arrayBuffer()));
  if (!mimeType)
    throw new Error(
      "Automatic transcription could not identify this audio format. Your original recording is still saved.",
    );
  return { mimeType, audioBase64: await blobToBase64(blob) };
}
