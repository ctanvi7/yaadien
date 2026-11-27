import { describe, expect, it, vi } from "vitest";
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
    fetcher.mockResolvedValueOnce(response("YQ==")).mockResolvedValueOnce(response("invalid!"));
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
});
