import { afterEach, describe, expect, it, vi } from "vitest";
import { readGeminiConfig, runGenerateSceneImage, runTranscribeMemory } from "@/lib/gemini.server";

const config = readGeminiConfig({ GEMINI_API_KEY: "test-key" });
const imageInput = {
  storyTitle: "Memory",
  visualGuide: "A village",
  scenePrompt: "A lane",
  sceneIndex: 0,
};
const audioInput = {
  audioBase64: "YQ==",
  mimeType: "audio/wav",
  durationSec: 2,
  languageHint: "Auto Detect",
};

const modelMetadata = () => Response.json({ supportedGenerationMethods: ["generateContent"] });
const imageResponse = () =>
  Response.json({
    candidates: [{ content: { parts: [{ inlineData: { mimeType: "image/png", data: "YQ==" } }] } }],
  });

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("Gemini server integration", () => {
  it("returns the no-key state without contacting the provider", async () => {
    const fetcher = vi.fn<typeof fetch>();
    const result = await runTranscribeMemory(audioInput, readGeminiConfig({}), fetcher);
    expect(result).toMatchObject({ ok: false, code: "AI_NOT_CONFIGURED" });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("accepts a supported image response and rejects invalid image data", async () => {
    const fetcher = vi.fn<typeof fetch>();
    const response = (data: string) =>
      Response.json({
        candidates: [{ content: { parts: [{ inlineData: { mimeType: "image/png", data } }] } }],
      });
    fetcher
      .mockResolvedValueOnce(modelMetadata())
      .mockResolvedValueOnce(response("YQ=="))
      .mockResolvedValueOnce(modelMetadata())
      .mockResolvedValueOnce(response("invalid!"));
    await expect(runGenerateSceneImage(imageInput, config, fetcher)).resolves.toMatchObject({
      ok: true,
      mimeType: "image/png",
      imageBase64: "YQ==",
    });
    await expect(runGenerateSceneImage(imageInput, config, fetcher)).resolves.toMatchObject({
      ok: false,
      code: "IMAGE_GENERATION_FAILED",
    });
  });

  it("reports a missing model without generating or logging provider content", async () => {
    const log = vi.spyOn(console, "info").mockImplementation(() => {});
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(
      Response.json(
        {
          error: { status: "NOT_FOUND", message: "private prompt test-key" },
        },
        { status: 404 },
      ),
    );
    const result = await runGenerateSceneImage(imageInput, config, fetcher);
    expect(result).toMatchObject({ ok: false, message: expect.stringContaining("HTTP 404") });
    expect(fetcher).toHaveBeenCalledTimes(1);
    const logged = JSON.stringify(log.mock.calls);
    expect(logged).toContain("NOT_FOUND");
    expect(logged).toContain("image generation");
    expect(logged).not.toMatch(/private prompt|test-key/);
  });

  it("blocks a model whose metadata says it cannot output images", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(
      Response.json({
        supportedGenerationMethods: ["generateContent"],
        outputModalities: ["TEXT"],
      }),
    );
    await expect(runGenerateSceneImage(imageInput, config, fetcher)).resolves.toMatchObject({
      ok: false,
      message: expect.stringContaining("does not support"),
    });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("retries an explicit 503 rejection once after backoff", async () => {
    vi.useFakeTimers();
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(modelMetadata())
      .mockResolvedValueOnce(Response.json({ error: { status: "UNAVAILABLE" } }, { status: 503 }))
      .mockResolvedValueOnce(imageResponse());
    const result = runGenerateSceneImage(imageInput, config, fetcher);
    await vi.advanceTimersByTimeAsync(499);
    expect(fetcher).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    await expect(result).resolves.toMatchObject({ ok: true });
    expect(fetcher).toHaveBeenCalledTimes(3);
  });

  it("honors the image timeout and does not auto-repeat an ambiguous generation", async () => {
    vi.useFakeTimers();
    const runtime = readGeminiConfig({
      GEMINI_API_KEY: "test-key",
      GEMINI_IMAGE_TIMEOUT_MS: "120000",
    });
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(modelMetadata())
      .mockImplementationOnce(
        (_url, init) =>
          new Promise((_resolve, reject) => {
            init?.signal?.addEventListener("abort", () =>
              reject(new DOMException("Aborted", "AbortError")),
            );
          }),
      );
    const result = runGenerateSceneImage(imageInput, runtime, fetcher);
    await vi.advanceTimersByTimeAsync(120_000);
    await expect(result).resolves.toMatchObject({ ok: false, code: "UPSTREAM_TIMEOUT" });
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
});
