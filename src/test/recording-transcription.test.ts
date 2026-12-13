// @vitest-environment node
import { afterEach, expect, it, vi } from "vitest";
import { runTranscribeMemory, readGeminiConfig } from "@/lib/gemini.server";
import { openApprovedStorybook } from "@/lib/storybook-pipeline";
import { AUTO_LANGUAGE, normalizeLanguage } from "@/lib/story-language";
import { transcribeRecording, mergeSpeech, speechWindows } from "@/lib/recording-transcription";
import { transcriptionResult } from "@/lib/speech-response";
import { MAX_AUDIO_BYTES, type TranscribeResult } from "@/lib/gemini-types";
import { canStartTranscription } from "@/lib/transcript-review";

const config = readGeminiConfig({ GEMINI_API_KEY: "mock" });
const audioBlob = new Blob([new Uint8Array([26, 69, 223, 163, 0, 1])], { type: "audio/webm" });
const input = { audioBase64: "GkXfowAB", mimeType: "audio/webm", durationSec: 30 };
const metadata = () => Response.json({ supportedGenerationMethods: ["generateContent"] });
const response = (text: string, finishReason = "STOP") =>
  Response.json({
    candidates: [{ finishReason, content: { parts: [{ text }] } }],
  });
function provider(text: string, reason = "STOP") {
  return vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(metadata())
    .mockResolvedValueOnce(response(text, reason));
}
afterEach(() => vi.unstubAllGlobals());

it.each([
  ["en-US", "English", "My grandmother sang."],
  ["hi", "Hindi", "\u0926\u093e\u0926\u0940"],
  ["kn-IN", "Kannada", "\u0c85\u0c9c\u0ccd\u0c9c\u0cbf"],
  ["TA", "Tamil", "\u0baa\u0bbe\u0b9f\u0bcd\u0b9f\u0bbf"],
  ["te_IN", "Telugu", "\u0c05\u0c2e\u0c4d\u0c2e"],
  ["und", "Original speech", "A usable transcript."],
])(
  "detects %s without a hint and persists the approved words and language",
  async (code, language, words) => {
    const fetcher = provider(JSON.stringify({ detectedLanguage: code, verbatimTranscript: words }));
    const result = await runTranscribeMemory(input, config, fetcher);
    if (!result.ok) throw new Error(result.code);
    expect(result.data.detectedLanguage).toBe(language);
    expect(result.data.verbatimTranscript).toBe(words);
    const prompt = JSON.parse(String(fetcher.mock.calls[1]![1]!.body)).contents[0].parts[0].text;
    expect(prompt).not.toContain("Optional preference");
    expect(prompt).toContain("primary speaker");
    expect(prompt).toContain("long pauses");
    const approvedTranscript = words + "!";
    const save = vi.fn(async () => {});
    const book = await openApprovedStorybook(
      { ...result.data, audioBlob, mimeType: audioBlob.type, durationSec: 30, approvedTranscript },
      "memory-test",
      { save, open: async () => {} },
    );
    expect(save).toHaveBeenCalledWith(
      expect.objectContaining({ language, approvedTranscript, verbatimTranscript: words }),
    );
    expect(book.scenes.map((s) => s.caption).join(" ")).toContain(approvedTranscript);
    expect(book.scenes.length).toBeGreaterThanOrEqual(4);
    expect(book.audioBlob).toBe(audioBlob);
  },
);

it("normalizes aliases without guessing English or overriding the audio with a preference", async () => {
  expect(normalizeLanguage(AUTO_LANGUAGE)).toBe("Original speech");
  for (const label of ["English", "english", "en"])
    expect(normalizeLanguage(label)).toBe("English");
  const result = await runTranscribeMemory(
    { ...input, languageHint: "English" },
    config,
    provider('{"detectedLanguage":"kn","verbatimTranscript":"Ajji kathe helidaru."}'),
  );
  expect(result).toMatchObject({ ok: true, data: { detectedLanguage: "Kannada" } });
});

it.each([
  "",
  "  ",
  "[NO SPEECH]",
  "[unclear] [noise]",
  "{}",
  "null",
  '{"verbatimTranscript":"unfinished',
  '{"verbatimTranscript":""}',
])("rejects unusable speech %s", async (text) => {
  expect(await runTranscribeMemory(input, config, provider(text))).toMatchObject({
    ok: false,
    code: "INVALID_RESPONSE",
  });
});
it("does not present a truncated response as complete", async () => {
  expect(await runTranscribeMemory(input, config, provider("We left", "MAX_TOKENS"))).toMatchObject(
    { ok: false, code: "INVALID_RESPONSE", partialTranscript: "We left" },
  );
});
it("keeps usable unclear speech with no optional metadata", async () => {
  const text = "Ajji told [unclear] about Mysore.";
  expect(
    await runTranscribeMemory(
      input,
      config,
      provider(JSON.stringify({ verbatimTranscript: text })),
    ),
  ).toMatchObject({
    ok: true,
    data: { verbatimTranscript: text, detectedLanguage: "Original speech" },
  });
});
it.each([
  [401, "TRANSCRIPTION_ACCESS_DENIED"],
  [403, "TRANSCRIPTION_ACCESS_DENIED"],
  [404, "TRANSCRIPTION_MODEL_UNAVAILABLE"],
  [400, "TRANSCRIPTION_REJECTED"],
  [500, "UPSTREAM_ERROR"],
  [429, "TRANSCRIPTION_RATE_LIMITED"],
] as const)("sanitizes speech HTTP %i", async (status, code) => {
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(metadata())
    .mockResolvedValueOnce(Response.json({ error: { message: "sensitive body" } }, { status }));
  const result = await runTranscribeMemory(input, config, fetcher);
  expect(result).toMatchObject({ ok: false, code });
  expect(JSON.stringify(result)).not.toContain("sensitive body");
});
it("does not automatically resubmit an uncertain network failure", async () => {
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(metadata())
    .mockRejectedValueOnce(new Error("network"));
  expect(await runTranscribeMemory(input, config, fetcher)).toMatchObject({
    ok: false,
    providerOutcomeUncertain: true,
  });
  expect(fetcher).toHaveBeenCalledTimes(2);
  const draft = {
    audioBlob,
    mimeType: audioBlob.type,
    durationSec: 30,
    detectedLanguage: AUTO_LANGUAGE,
    source: "recording" as const,
    id: "current",
    recordedAt: "now",
    transcriptionState: "started" as const,
  };
  expect(canStartTranscription(draft, "now", false, true)).toBe(false);
  expect(canStartTranscription(draft, "now", true, true)).toBe(true);
});
it("reads language metadata from the configured secondary STT path", async () => {
  const cfg = readGeminiConfig({
    STT_MODEL: "asr",
    STT_TRANSCRIPTIONS_URL: "https://speech.example/transcribe",
  });
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValue(Response.json({ language: "hi", text: "Dadi ne kahani sunai." }));
  expect(await runTranscribeMemory(input, cfg, fetcher)).toMatchObject({
    ok: true,
    data: { detectedLanguage: "Hindi" },
  });
});

it.each([30, 120, 300, 600])(
  "sends one intact compressed recording at %i seconds",
  async (durationSec) => {
    const request = vi.fn(async () => transcriptionResult("First. Last.", "en"));
    const result = await transcribeRecording(
      { audioBlob, durationSec },
      request,
      2000,
      () => false,
    );
    expect(result.mode).toBe("automatic");
    expect(request).toHaveBeenCalledExactlyOnceWith({ ...input, durationSec });
  },
);
it("preserves repetitions outside overlap and removes only a matching seam", () => {
  expect(mergeSpeech("We went to Mysore.", "to Mysore and back.", true)).toBe(
    "We went to Mysore. and back.",
  );
  expect(mergeSpeech("Hello", "Hello", false)).toBe("Hello Hello");
  expect(mergeSpeech("First", "Second", true)).toBe("First Second");
});
it("shortens only digital gaps in the provider copy while preserving quiet speech", async () => {
  const samples = new Float32Array(16000 * 15);
  samples[0] = 0.1;
  samples[samples.length - 1] = 0.0005;
  const [part] = [...speechWindows(samples)];
  expect(part!.durationSec).toBe(16002 / 16000);
  const data = await part!.blob.arrayBuffer();
  expect(new DataView(data).getInt16(data.byteLength - 2, true)).toBeGreaterThan(0);
  expect(samples.length).toBe(16000 * 15);
});
it("skips digital silence, retains quiet speech and uses gaps before hard cuts", () => {
  expect([...speechWindows(new Float32Array(16000))]).toHaveLength(0);
  const samples = new Float32Array(402 * 16000).fill(0.0005);
  samples.fill(0, 295 * 16000, 296 * 16000);
  const parts = [...speechWindows(samples)];
  expect(parts).toHaveLength(2);
  expect(parts[1]?.overlap).toBe(false);
  expect(parts.reduce((sum, p) => sum + p.durationSec, 0)).toBe(402);
});
it.each([false, true])(
  "processes oversized audio sequentially, partial failure %s",
  async (fail) => {
    const samples = new Float32Array(401 * 16000).fill(0.1);
    vi.stubGlobal(
      "OfflineAudioContext",
      class {
        async decodeAudioData() {
          return { numberOfChannels: 1, getChannelData: () => samples };
        }
      },
    );
    const original = new Blob([new Uint8Array(MAX_AUDIO_BYTES + 1)]);
    let active = 0;
    const times: number[] = [];
    const result = await transcribeRecording(
      { audioBlob: original, durationSec: 401 },
      async (part) => {
        expect(++active).toBe(1);
        times.push(part.durationSec);
        expect(part.mimeType).toBe("audio/wav");
        expect(part.audioBase64.length).toBeLessThan(16 * 1024 * 1024);
        await Promise.resolve();
        active--;
        if (times.length === 2 && fail)
          return {
            ok: false,
            code: "TRANSCRIPTION_UNAVAILABLE",
            message: "offline",
          } as TranscribeResult;
        return transcriptionResult(
          times.length === 1 ? "We visited the market" : "the market together.",
          "en",
        );
      },
      2000,
      () => false,
    );
    expect(times).toEqual([300, 102]);
    expect(original.size).toBe(MAX_AUDIO_BYTES + 1);
    if (fail) expect(result).toMatchObject({ mode: "manual", partial: "We visited the market" });
    else
      expect(result).toMatchObject({
        mode: "automatic",
        result: { data: { verbatimTranscript: "We visited the market together." } },
      });
  },
);

it("keeps an oversized stereo input in one request if the mono copy fits", () => {
  const parts = [...speechWindows(new Float32Array(330 * 16000).fill(0.2))];
  expect(parts).toHaveLength(1);
  expect(parts[0]?.blob.size).toBeLessThan(MAX_AUDIO_BYTES);
});
it("offers recovery outside automatic bounds without dispatching audio", async () => {
  const request = vi.fn();
  for (const draft of [
    { audioBlob, durationSec: 1801 },
    { audioBlob: new Blob(), durationSec: 1 },
  ]) {
    const result = await transcribeRecording(draft, request, 1000, () => false);
    expect(result.mode).toBe("manual");
  }
  expect(request).not.toHaveBeenCalled();
});
it("does not dispatch more speech when manual entry takes over", async () => {
  const request = vi.fn();
  const result = await transcribeRecording(
    { audioBlob, durationSec: 30 },
    request,
    1000,
    () => true,
  );
  expect(result).toMatchObject({ mode: "manual", code: "CANCELLED" });
  expect(request).not.toHaveBeenCalled();
});
