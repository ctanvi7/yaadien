// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { encodeRecordingForTranscription } from "@/lib/audio-utils";
import type { PersistedDraftRecord } from "@/lib/media-db";
import { getTranscriptForReview } from "@/lib/storybook-pipeline";
import { getGeminiStatus, readGeminiConfig, runTranscribeMemory } from "@/lib/gemini.server";
import {
  canSaveAutomaticTranscript,
  canStartTranscription,
  prepareTranscriptReview,
} from "@/lib/transcript-review";

const config = readGeminiConfig({ GEMINI_API_KEY: "test-key" });
const webm = Uint8Array.from([0x1a, 0x45, 0xdf, 0xa3, 5, 6]);
const input = {
  audioBase64: Buffer.from(webm).toString("base64"),
  mimeType: "audio/wav",
  durationSec: 4,
  languageHint: "Auto Detect",
};
const metadata = () => Response.json({ supportedGenerationMethods: ["generateContent"] });

describe("transcription and recovery", () => {
  it("round-trips browser WebM bytes and corrects a mismatched Blob MIME label", async () => {
    const original = new Blob([webm], { type: "audio/wav" });
    const encoded = await encodeRecordingForTranscription(original);
    expect(encoded).toEqual({ audioBase64: input.audioBase64, mimeType: "audio/webm" });
    expect(original.type).toBe("audio/wav");
  });

  it("uses a separate model and sends only a verbatim task with minimal thinking", async () => {
    const spoken = "ಅಜ್ಜಿ और my brother walked home.";
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(metadata())
      .mockResolvedValueOnce(
        Response.json({
          candidates: [{ finishReason: "STOP", content: { parts: [{ text: spoken }] } }],
        }),
      );
    const result = await runTranscribeMemory(input, config, fetcher);
    expect(result).toMatchObject({ ok: true, data: { verbatimTranscript: spoken } });
    const [url, request] = fetcher.mock.calls[1]!;
    expect(url).toContain("/models/gemini-3.1-flash-lite:generateContent");
    expect(JSON.parse(String(request?.body))).toMatchObject({
      contents: [
        {
          parts: [
            expect.anything(),
            { inlineData: { mimeType: "audio/webm", data: input.audioBase64 } },
          ],
        },
      ],
      generationConfig: { thinkingConfig: { thinkingLevel: "minimal" } },
    });
  });

  it("rejects invalid audio before making a network request", async () => {
    const fetcher = vi.fn<typeof fetch>();
    await expect(
      runTranscribeMemory({ ...input, audioBase64: "AAAA" }, config, fetcher),
    ).resolves.toMatchObject({ ok: false, code: "INVALID_AUDIO" });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("keeps the timed-out recording available for manual review", async () => {
    vi.useFakeTimers();
    try {
      const fetcher = vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(metadata())
        .mockImplementationOnce(
          (_url, options) =>
            new Promise((_resolve, reject) => {
              options?.signal?.addEventListener("abort", () =>
                reject(new DOMException("Aborted", "AbortError")),
              );
            }),
        );
      const request = runTranscribeMemory(input, config, fetcher);
      await vi.advanceTimersByTimeAsync(30_000);
      await expect(request).resolves.toMatchObject({ ok: false, code: "UPSTREAM_TIMEOUT" });
      expect(fetcher).toHaveBeenCalledTimes(2);
      const transcript = "ಅಜ್ಜಿ और my brother walked home.";
      expect(prepareTranscriptReview(`  ${transcript}  `)).toMatchObject({
        verbatimTranscript: transcript,
        approvedTranscript: transcript,
        segments: [],
      });
      expect(prepareTranscriptReview(" \n ")).toBeNull();
      expect(input.audioBase64).toBe(Buffer.from(webm).toString("base64"));
    } finally {
      vi.useRealTimers();
    }
  });

  it("uses an explicitly configured compatible provider after Gemini rejects the model", async () => {
    const alternate = readGeminiConfig({
      GEMINI_API_KEY: "test-key",
      STT_TRANSCRIPTIONS_URL: "https://speech.example/v1/audio/transcriptions",
      STT_MODEL: "whisper-1",
    });
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ error: { status: "NOT_FOUND" } }, { status: 404 }))
      .mockResolvedValueOnce(Response.json({ text: "My grandmother sang." }));
    await expect(runTranscribeMemory(input, alternate, fetcher)).resolves.toMatchObject({
      ok: true,
      data: { verbatimTranscript: "My grandmother sang." },
    });
    const [url, request] = fetcher.mock.calls[1]!;
    expect(String(url)).toBe("https://speech.example/v1/audio/transcriptions");
    expect((request?.body as FormData).get("file")).toMatchObject({ type: "audio/webm" });
  });
});

it("keeps the browser waiting for a successful 22-second provider response", async () => {
  vi.useFakeTimers();
  try {
    const env = { GEMINI_API_KEY: "test-key" };
    const waitMs = getGeminiStatus(env).transcriptionClientTimeoutMs;
    expect(waitMs).toBe(45_000);
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(metadata())
      .mockImplementationOnce(
        () => new Promise((resolve) => setTimeout(() => resolve(success()), 22_000)),
      );
    const review = getTranscriptForReview(
      runTranscribeMemory({ ...input, durationSec: 59 }, config, fetcher),
      waitMs,
    );
    await vi.advanceTimersByTimeAsync(22_000);
    await expect(review).resolves.toMatchObject({ mode: "automatic", result: { ok: true } });
    expect(fetcher).toHaveBeenCalledTimes(2);
  } finally {
    vi.useRealTimers();
  }
});

it("retries an explicit 503 within the generation budget", async () => {
  vi.useFakeTimers();
  try {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(metadata())
      .mockResolvedValueOnce(Response.json({ error: { status: "UNAVAILABLE" } }, { status: 503 }))
      .mockResolvedValueOnce(success());
    const review = getTranscriptForReview(runTranscribeMemory(input, config, fetcher));
    await vi.advanceTimersByTimeAsync(500);
    await expect(review).resolves.toMatchObject({ mode: "automatic", result: { ok: true } });
    expect(fetcher).toHaveBeenCalledTimes(3);
  } finally {
    vi.useRealTimers();
  }
});

it("reserves model validation, alternate provider and transport time", () => {
  expect(
    getGeminiStatus({
      GEMINI_API_KEY: "test-key",
      GEMINI_TRANSCRIPTION_TIMEOUT_MS: "120000",
      STT_TRANSCRIPTIONS_URL: "https://speech.example/transcriptions",
      STT_MODEL: "speech",
    }).transcriptionClientTimeoutMs,
  ).toBe(160_000);
});

it("does not retry a quota rejection", async () => {
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(metadata())
    .mockResolvedValueOnce(Response.json({}, { status: 429 }));
  await expect(
    getTranscriptForReview(runTranscribeMemory(input, config, fetcher)),
  ).resolves.toMatchObject({
    mode: "manual",
    code: "TRANSCRIPTION_RATE_LIMITED",
    retryable: false,
  });
  expect(fetcher).toHaveBeenCalledTimes(2);
});

it("claims once across reloads and discards a late response after manual entry", async () => {
  const audioBlob = new Blob([webm], { type: "audio/webm" });
  const draft: PersistedDraftRecord = {
    id: "current",
    recordedAt: "2026-11-30",
    audioBlob,
    mimeType: audioBlob.type,
    durationSec: 4,
    source: "recording",
    detectedLanguage: "Auto Detect",
  };
  const stamp = draft.recordedAt;
  expect(canStartTranscription(draft, stamp, false)).toBe(true);
  const claimed = { ...draft, transcriptionState: "started" as const };
  expect(canStartTranscription({ ...claimed }, stamp, false)).toBe(false);
  expect(canStartTranscription(claimed, stamp, true)).toBe(false);
  expect(canSaveAutomaticTranscript(claimed, stamp)).toBe(true);
  const manual = {
    ...claimed,
    transcriptionState: "manual" as const,
    approvedTranscript: "My own words.",
  };
  expect(canSaveAutomaticTranscript(manual, stamp)).toBe(false);
  expect(canSaveAutomaticTranscript(claimed, "new-recording")).toBe(false);
  expect(manual.approvedTranscript).toBe("My own words.");
  expect(await manual.audioBlob.arrayBuffer()).toEqual(await audioBlob.arrayBuffer());
});

function success() {
  return Response.json({
    candidates: [{ finishReason: "STOP", content: { parts: [{ text: "My grandmother sang." }] } }],
  });
}
