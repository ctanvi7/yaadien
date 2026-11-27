// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { encodeRecordingForTranscription } from "@/lib/audio-utils";
import { readGeminiConfig, runTranscribeMemory } from "@/lib/gemini.server";
import { prepareTranscriptReview } from "@/lib/transcript-review";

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
