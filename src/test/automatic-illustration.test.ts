import { expect, it, vi } from "vitest";
import { readGeminiConfig, runGenerateSceneImage } from "@/lib/gemini.server";
import { buildWatercolorPrompt } from "@/lib/watercolor-prompt";
import { illustrateStorybook, openApprovedStorybook } from "@/lib/storybook-pipeline";

const env = {
  IMAGE_PROVIDER: "cloudflare",
  CLOUDFLARE_ACCOUNT_ID: "a".repeat(32),
  CLOUDFLARE_API_TOKEN: "test-token",
  GEMINI_API_KEY: "test-key",
};
const stories = [
  {
    cast: "Cinderella and the prince",
    action: "The prince gives Cinderella her glass slipper",
    objects: ["glass slipper"],
    setting: "",
  },
  {
    cast: "Two children",
    action: "Two children release paper boats",
    objects: ["paper boats", "rainwater"],
    setting: "A flooded lane during the monsoon",
  },
  {
    cast: "A woman",
    action: "A woman arranges diyas",
    objects: ["diyas"],
    setting: "A courtyard at Deepavali",
  },
  {
    cast: "Ajji",
    action: "Ajji pours tea",
    objects: ["steel cup", "tea"],
    setting: "A veranda in Karnataka",
  },
];
const scene = {
  storyTitle: "A story",
  sceneIndex: 0,
  scenePrompt: "",
  visualGuide: "",
  groundedVisuals: true,
  visualSpec: { ...stories[0]!, atmosphere: "", continuity: "", framing: "Medium shot" },
};
const original = "/9j/AQIDBAUGBwgJ";
const better = "/9j/AAIDBAUGBwgJ";
const painted = (image: string) => Response.json({ success: true, result: { image } });
const review = (passed: boolean) =>
  Response.json({
    candidates: [
      {
        content: {
          parts: [
            {
              text: JSON.stringify({
                characters: true,
                action: true,
                objects: passed,
                setting: true,
                composition: true,
                clearFailure: !passed,
                reason: passed ? "Object visible" : "Object absent",
              }),
            },
          ],
        },
      },
    ],
  });

it.each(stories)(
  "keeps the approved action, cast, and props visible in the prompt: $action",
  (spec) => {
    const prompt = buildWatercolorPrompt({
      ...scene,
      visualSpec: { ...scene.visualSpec, ...spec },
    });
    expect(prompt).toContain(`Primary action: ${spec.action}`);
    for (const object of spec.objects) expect(prompt).toContain(object);
    expect(prompt).toContain(spec.cast);
    expect(prompt).toContain(spec.setting);
    expect(prompt).toContain("Dreamy watercolor");
  },
);

it("checks the actual generated images and repairs a clearly wrong illustration only once", async () => {
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(painted(original))
    .mockResolvedValueOnce(review(false))
    .mockResolvedValueOnce(painted(better))
    .mockResolvedValueOnce(review(true));
  const cfg = readGeminiConfig({ ...env, ILLUSTRATION_QUALITY_CHECK: "true" });
  await expect(runGenerateSceneImage(scene, cfg, fetcher)).resolves.toMatchObject({
    imageBase64: better,
  });
  expect(fetcher).toHaveBeenCalledTimes(4);
  const calls = fetcher.mock.calls.map(([, init]) => JSON.parse(String(init?.body)));
  expect(calls[1].contents[0].parts[1].inlineData.data).toBe(original);
  expect(calls[3].contents[0].parts[1].inlineData.data).toBe(better);
  expect(calls[2].prompt).toMatch(/glass slipper/);
});

it("preserves the first image when the reviewer is disabled, fails, or cannot distinguish the second", async () => {
  for (const mode of ["disabled", "error", "tie"]) {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(painted(original));
    if (mode === "error") fetcher.mockResolvedValueOnce(Response.json({}, { status: 503 }));
    if (mode === "tie")
      fetcher
        .mockResolvedValueOnce(review(false))
        .mockResolvedValueOnce(painted(better))
        .mockResolvedValueOnce(review(false));
    const cfg = readGeminiConfig({
      ...env,
      ILLUSTRATION_QUALITY_CHECK: String(mode !== "disabled"),
    });
    await expect(runGenerateSceneImage(scene, cfg, fetcher)).resolves.toMatchObject({
      imageBase64: original,
    });
    expect(fetcher).toHaveBeenCalledTimes(mode === "disabled" ? 1 : mode === "error" ? 2 : 4);
  }
});

it("stops the saved story's batch on quota exhaustion and preserves its audio and captions", async () => {
  const audio = new Blob(["original voice"], { type: "audio/webm" });
  const story = await openApprovedStorybook(
    {
      audioBlob: audio,
      mimeType: audio.type,
      durationSec: 12,
      detectedLanguage: "Kannada",
      approvedTranscript: Array(4).fill("ಅಜ್ಜಿ ಚಹಾ ಸುರಿಸಿದರು.").join("\n"),
    },
    "memory-quota",
    { save: async () => {}, open: async () => {} },
  );
  const caption = story.scenes[0]?.caption;
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ errors: [{ code: 3036 }] }, { status: 429 }));
  const cfg = readGeminiConfig({ ...env, ILLUSTRATION_QUALITY_CHECK: "true" });
  await illustrateStorybook(
    story,
    () => runGenerateSceneImage(scene, cfg, fetcher),
    async (id, patch) => {
      Object.assign(
        story.scenes.find((item) => item.id === id)!,
        patch,
      );
    },
  );
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(story.audioBlob).toBe(audio);
  expect(story.scenes[0]).toMatchObject({ caption, imageStatus: "failed" });
  expect(story.scenes.every((item) => item.placeholderImage)).toBe(true);
});

it("keeps the original if a repair exhausts quota and makes no more provider calls", async () => {
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(painted(original))
    .mockResolvedValueOnce(review(false))
    .mockResolvedValueOnce(Response.json({ errors: [{ code: 3036 }] }, { status: 429 }));
  vi.stubGlobal("fetch", fetcher);
  try {
    const cfg = readGeminiConfig({
      ...env,
      CLOUDFLARE_ACCOUNT_ID: "b".repeat(32),
      ILLUSTRATION_QUALITY_CHECK: "true",
    });
    await expect(
      runGenerateSceneImage({ ...scene, storyId: "memory-repair-quota" }, cfg),
    ).resolves.toMatchObject({ imageBase64: original });
    await expect(
      runGenerateSceneImage({ ...scene, storyId: "memory-repair-quota", sceneIndex: 1 }, cfg),
    ).resolves.toMatchObject({ code: "IMAGE_QUOTA_EXHAUSTED" });
    expect(fetcher).toHaveBeenCalledTimes(3);
  } finally {
    vi.unstubAllGlobals();
  }
});

it("repairs a covered essential hairstyle once without dropping it from the retry", async () => {
  const appearanceReview = (visible: boolean) =>
    Response.json({
      candidates: [
        {
          content: {
            parts: [
              {
                text: JSON.stringify({
                  characters: true,
                  action: true,
                  objects: true,
                  setting: true,
                  composition: true,
                  appearance: visible,
                  clearFailure: !visible,
                  reason: visible ? "Golden hair visible" : "Essential hair covered",
                }),
              },
            ],
          },
        },
      ],
    });
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(painted(original))
    .mockResolvedValueOnce(appearanceReview(false))
    .mockResolvedValueOnce(painted(better))
    .mockResolvedValueOnce(appearanceReview(true));
  const result = await runGenerateSceneImage(
    {
      ...scene,
      visualSpec: {
        ...scene.visualSpec,
        cast: "Rapunzel and the prince",
        action: "The prince climbs Rapunzel's golden hair",
        objects: ["golden hair"],
        appearanceFocus: "Very long golden hair visible and unobstructed; hair uncovered.",
      },
    },
    readGeminiConfig({ ...env, ILLUSTRATION_QUALITY_CHECK: "true" }),
    fetcher,
  );
  expect(result).toMatchObject({ ok: true, imageBase64: better });
  expect(fetcher).toHaveBeenCalledTimes(4);
  const retry = JSON.parse(String(fetcher.mock.calls[2]?.[1]?.body)).prompt;
  expect(retry).toContain("Very long golden hair visible");
  expect(retry).toContain("No headscarf, hijab, veil");
});

it("captures the exact Cloudflare prompts and repair decision only with local debug enabled", async () => {
  const cfg = readGeminiConfig({ ...env, ILLUSTRATION_QUALITY_CHECK: "true" });
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(painted(original))
    .mockResolvedValueOnce(review(false))
    .mockResolvedValueOnce(painted(better))
    .mockResolvedValueOnce(review(true));
  vi.stubEnv("ILLUSTRATION_DEBUG", "true");
  try {
    const result = await runGenerateSceneImage(scene, cfg, fetcher);
    expect(result.diagnostics?.prompts.map((prompt) => prompt.text)).toEqual(
      [0, 2].map((index) => JSON.parse(String(fetcher.mock.calls[index]?.[1]?.body)).prompt),
    );
    expect(result.diagnostics).toMatchObject({
      provider: "cloudflare",
      steps: 4,
      visionEnabled: true,
      reviews: [
        { result: "Mismatch", reason: "Object absent" },
        { result: "No clear mismatch", reason: "Object visible" },
      ],
      repair: { attempted: true, reason: "Clear mismatch in: objects." },
      outcome: "Repair image selected",
    });
    expect(JSON.stringify(result.diagnostics)).not.toMatch(/test-token|test-key|imageBase64/);
  } finally {
    vi.unstubAllEnvs();
  }
  const keylessDebug = vi.fn<typeof fetch>().mockResolvedValueOnce(painted(original));
  const result = await runGenerateSceneImage(scene, readGeminiConfig(env), keylessDebug);
  expect(result).not.toHaveProperty("diagnostics");
});

it("keeps the original image and reports the configured vision model on a 404", async () => {
  vi.stubEnv("ILLUSTRATION_DEBUG", "true");
  try {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(painted(original))
      .mockResolvedValueOnce(Response.json({ error: { status: "NOT_FOUND" } }, { status: 404 }));
    const cfg = readGeminiConfig({
      ...env,
      ILLUSTRATION_QUALITY_CHECK: "true",
      GEMINI_VISION_MODEL: "models/gemini-2.5-flash",
    });
    await expect(runGenerateSceneImage(scene, cfg, fetcher)).resolves.toMatchObject({
      imageBase64: original,
      diagnostics: {
        reviews: [{ result: "Unavailable", reason: "gemini-2.5-flash: NOT_FOUND (HTTP 404)" }],
      },
    });
    expect(String(fetcher.mock.calls[1]?.[0])).toContain(
      "/models/gemini-2.5-flash:generateContent",
    );
    expect(fetcher).toHaveBeenCalledTimes(2);
  } finally {
    vi.unstubAllEnvs();
  }
});
