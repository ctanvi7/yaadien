import { afterEach, describe, expect, it, vi } from "vitest";
import { readQuotaResponse } from "@/lib/gemini-quota";
import { readGeminiConfig, runGenerateSceneImage } from "@/lib/gemini.server";
import { originalCaptionLanguage } from "@/lib/story-data";

const config = readGeminiConfig({ GEMINI_API_KEY: "test-key" });
const scene = {
  storyId: "memory-test",
  storyTitle: "Memory",
  visualGuide: "Village",
  scenePrompt: "Lane",
  sceneIndex: 0,
};
const metadata = () => Response.json({ supportedGenerationMethods: ["generateContent"] });
const success = () =>
  Response.json({
    candidates: [{ content: { parts: [{ inlineData: { mimeType: "image/png", data: "YQ==" } }] } }],
  });

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("image quota recovery", () => {
  it("uses the longest provider delay, including date headers and fractional RetryInfo", () => {
    const payload = {
      error: {
        details: [{ "@type": "type.googleapis.com/google.rpc.RetryInfo", retryDelay: "2.5s" }],
      },
    };
    expect(readQuotaResponse(payload, "1")).toEqual({ exhausted: false, retryAfterMs: 2500 });
    expect(readQuotaResponse(payload, "Thu, 01 Jan 1970 00:00:04 GMT", 0).retryAfterMs).toBe(4000);
  });

  it("ends immediately on zero or daily quota, even with RetryInfo", async () => {
    const payload = {
      error: {
        status: "RESOURCE_EXHAUSTED",
        details: [
          {
            "@type": "type.googleapis.com/google.rpc.QuotaFailure",
            violations: [{ quotaId: "GenerateRequestsPerDayPerProject", quotaValue: "10" }],
          },
          { "@type": "type.googleapis.com/google.rpc.RetryInfo", retryDelay: "1s" },
        ],
      },
    };
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(metadata())
      .mockResolvedValueOnce(Response.json(payload, { status: 429 }));
    await expect(runGenerateSceneImage(scene, config, fetcher)).resolves.toMatchObject({
      ok: false,
      code: "IMAGE_QUOTA_EXHAUSTED",
    });
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(
      readQuotaResponse({ error: { message: "Quota exceeded, limit: 0" } }, null).exhausted,
    ).toBe(true);
  });

  it("retries a transient 429 only after the provider delay", async () => {
    vi.useFakeTimers();
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(metadata())
      .mockResolvedValueOnce(
        Response.json(
          { error: { status: "RESOURCE_EXHAUSTED" } },
          { status: 429, headers: { "Retry-After": "2" } },
        ),
      )
      .mockResolvedValueOnce(success());
    const pending = runGenerateSceneImage(scene, config, fetcher);
    await vi.advanceTimersByTimeAsync(1999);
    expect(fetcher).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    await expect(pending).resolves.toMatchObject({ ok: true });
  });

  it("returns control to playback when retry-after exceeds the request budget", async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(metadata())
      .mockResolvedValueOnce(Response.json({}, { status: 429, headers: { "Retry-After": "90" } }));
    await expect(runGenerateSceneImage(scene, config, fetcher)).resolves.toMatchObject({
      ok: false,
      code: "IMAGE_RATE_LIMITED",
      retryAfterMs: 90_000,
    });
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("permits only one concurrent image request per story", async () => {
    let release!: (response: Response) => void;
    let started!: () => void;
    const startedRequest = new Promise<void>((resolve) => {
      started = resolve;
    });
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(metadata())
      .mockImplementationOnce(() => {
        started();
        return new Promise((resolve) => {
          release = resolve;
        });
      });
    vi.stubGlobal("fetch", fetcher);
    const first = runGenerateSceneImage(scene, config);
    await startedRequest;
    await expect(runGenerateSceneImage({ ...scene, sceneIndex: 1 }, config)).resolves.toMatchObject(
      { ok: false, code: "IMAGE_BUSY" },
    );
    release(success());
    await expect(first).resolves.toMatchObject({ ok: true });
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
});

it("uses Hindi for Devanagari captions even on older stories saved with a Kannada default", () => {
  expect(originalCaptionLanguage("दादी घर गईं।", "Kannada")).toBe("Hindi");
  expect(originalCaptionLanguage("ಅಜ್ಜಿ ಮನೆಗೆ ಹೋದರು.", "Original speech")).toBe("Kannada");
  expect(originalCaptionLanguage("Mixed speech", "Original speech")).toBe("original captions");
});
