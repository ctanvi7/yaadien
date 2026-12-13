import { describe, expect, it, vi } from "vitest";
import { CLOUDFLARE_IMAGE_MODEL } from "@/lib/cloudflare-image.server";
import { getGeminiStatus, readGeminiConfig, runGenerateSceneImage } from "@/lib/gemini.server";

const accountId = "a".repeat(32);
const env = {
  IMAGE_PROVIDER: "cloudflare",
  CLOUDFLARE_ACCOUNT_ID: accountId,
  CLOUDFLARE_API_TOKEN: "test-token",
};
const scene = {
  storyId: "memory-test",
  storyTitle: "Tea with Ajji",
  visualGuide: "Ajji has silver hair, wears an indigo sari, and lives in a tiled village house.",
  scenePrompt: "Ajji pours tea in the courtyard.",
  sceneCount: 4,
  sceneIndex: 0,
};
const image = "/9j/AQIDBAUGBwgJ";

describe("Cloudflare story illustrations", () => {
  it("starts keyless and exposes image readiness independently of Gemini", async () => {
    const fetcher = vi.fn<typeof fetch>();
    expect(getGeminiStatus({ IMAGE_PROVIDER: "cloudflare" })).toMatchObject({
      configured: false,
      imageConfigured: false,
    });
    expect(getGeminiStatus(env)).toMatchObject({
      configured: false,
      imageConfigured: true,
      imageModel: CLOUDFLARE_IMAGE_MODEL,
    });
    expect(JSON.stringify(getGeminiStatus(env))).not.toContain(env.CLOUDFLARE_API_TOKEN);
    await expect(
      runGenerateSceneImage(scene, readGeminiConfig({ IMAGE_PROVIDER: "cloudflare" }), fetcher),
    ).resolves.toMatchObject({ ok: false, code: "AI_NOT_CONFIGURED" });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("sends the same visual guide and a distinct action for each page", async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockImplementation(async () => Response.json({ success: true, result: { image } }));
    const cfg = readGeminiConfig(env);
    for (const [index, action] of [
      "pours tea",
      "sets down a cup",
      "watches the rain",
      "waves goodbye",
    ].entries()) {
      await expect(
        runGenerateSceneImage(
          {
            ...scene,
            sceneIndex: index,
            scenePrompt: action,
            groundedVisuals: true,
            visualSpec: {
              action,
              cast: "Ajji",
              objects: [],
              setting: "",
              atmosphere: "",
              continuity: "",
            },
          },
          cfg,
          fetcher,
        ),
      ).resolves.toEqual({ ok: true, mimeType: "image/jpeg", imageBase64: image });
      const [url, options] = fetcher.mock.calls[index]!;
      expect(url).toBe(
        `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/run/${CLOUDFLARE_IMAGE_MODEL}`,
      );
      expect(options?.headers).toMatchObject({ Authorization: "Bearer test-token" });
      const body = JSON.parse(String(options?.body));
      expect(body.steps).toBe(4);
      expect(body.prompt).toContain(scene.visualGuide);
      expect(body.prompt).toContain(`Page ${index + 1} of 4`);
      expect(body.prompt).toContain(action);
      expect(body.prompt.length).toBeLessThanOrEqual(2048);
    }
  });

  it("distinguishes daily quota from a temporary rate limit and keeps provider errors private", async () => {
    const cfg = readGeminiConfig(env);
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        Response.json({ errors: [{ code: 3036, message: "private detail" }] }, { status: 429 }),
      )
      .mockResolvedValueOnce(
        Response.json({ success: false }, { status: 429, headers: { "Retry-After": "5" } }),
      )
      .mockResolvedValueOnce(Response.json({ success: true, result: { image: "QUJDRA==" } }));
    const quota = await runGenerateSceneImage(scene, cfg, fetcher);
    expect(quota).toMatchObject({ ok: false, code: "IMAGE_QUOTA_EXHAUSTED" });
    expect(JSON.stringify(quota)).not.toContain("private detail");
    await expect(runGenerateSceneImage(scene, cfg, fetcher)).resolves.toMatchObject({
      ok: false,
      code: "IMAGE_RATE_LIMITED",
      retryAfterMs: 5000,
    });
    await expect(runGenerateSceneImage(scene, cfg, fetcher)).resolves.toMatchObject({
      ok: false,
      code: "IMAGE_GENERATION_FAILED",
    });
  });
});

it("logs HTTP status and numeric provider codes without logging private data", async () => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  try {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        Response.json(
          { errors: [{ code: 10000, message: "private provider detail" }] },
          { status: 403 },
        ),
      );
    await expect(
      runGenerateSceneImage(scene, readGeminiConfig(env), fetcher),
    ).resolves.toMatchObject({ ok: false, code: "IMAGE_GENERATION_FAILED" });
    expect(warn).toHaveBeenCalledWith(
      "[yaadein:cloudflare-image]",
      expect.objectContaining({
        httpStatus: 403,
        providerCodes: [10000],
        outcome: "provider-error",
      }),
    );
    expect(JSON.stringify(warn.mock.calls)).not.toMatch(
      /test-token|private provider detail|pours tea/,
    );
  } finally {
    warn.mockRestore();
  }
});

it("allows an eight-step Schnell render without changing provider and falls back to four for invalid settings", async () => {
  const fetcher = vi
    .fn<typeof fetch>()
    .mockImplementation(async () => Response.json({ success: true, result: { image } }));
  for (const [value, expected] of [
    ["8", 8],
    ["9", 4],
    ["4.5", 4],
    ["", 4],
  ] as const) {
    const cfg = readGeminiConfig({ ...env, CLOUDFLARE_IMAGE_STEPS: value });
    await expect(runGenerateSceneImage(scene, cfg, fetcher)).resolves.toMatchObject({ ok: true });
    const [url, options] = fetcher.mock.calls.at(-1)!;
    expect(url).toContain(CLOUDFLARE_IMAGE_MODEL);
    expect(JSON.parse(String(options?.body))).toMatchObject({ steps: expected });
  }
});
