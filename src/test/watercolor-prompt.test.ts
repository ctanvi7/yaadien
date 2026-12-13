import { expect, it, vi } from "vitest";
import { sceneVisualSpecSchema } from "@/lib/gemini-types";
import {
  readGeminiConfig,
  runGenerateSceneImage,
  runGenerateStoryScenes,
} from "@/lib/gemini.server";
import { buildWatercolorPrompt } from "@/lib/watercolor-prompt";

const scene = {
  storyTitle: "Paper boats",
  groundedVisuals: true,
  sceneCount: 4,
  sceneIndex: 1,
  sceneCaption: "Two children launch paper boats in rainwater.",
  scenePrompt: "A group posing in the lane.",
  visualGuide: "The same children wear the same blue and yellow raincoats.",
  visualSpec: sceneVisualSpecSchema.parse({
    cast: "Exactly two children in blue and yellow raincoats",
    action: "Two children launch folded paper boats in rainwater",
    objects: ["paper boats", "rainwater"],
    setting: "A wet village lane",
    atmosphere: "Monsoon afternoon",
    continuity: "Same children and raincoats as the first page",
  }),
};

it("sends the paper-boat action and objects before continuity and art direction to Cloudflare", async () => {
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValue(Response.json({ success: true, result: { image: "/9j/AQIDBAUGBwgJ" } }));
  const cfg = readGeminiConfig({
    IMAGE_PROVIDER: "cloudflare",
    CLOUDFLARE_ACCOUNT_ID: "a".repeat(32),
    CLOUDFLARE_API_TOKEN: "test-token",
  });
  await expect(runGenerateSceneImage(scene, cfg, fetcher)).resolves.toMatchObject({ ok: true });
  const prompt: string = JSON.parse(String(fetcher.mock.calls[0]?.[1]?.body)).prompt;
  expect(
    prompt
      .split("\n")
      .slice(2)
      .filter((line) => !line.startsWith("Persistent"))
      .slice(0, 3),
  ).toEqual([
    "On-screen cast only: Exactly two children in blue and yellow raincoats",
    "Primary action: Two children launch folded paper boats in rainwater",
    "Show prominently: paper boats, rainwater.",
  ]);
  expect(prompt).toContain(scene.visualGuide);
  expect(prompt).toContain("Dreamy watercolor, hand-painted on textured ivory paper");
  expect(prompt).not.toContain("posing");
});

it("keeps every essential object when a long continuity guide fills the prompt budget", () => {
  const prompt = buildWatercolorPrompt({ ...scene, visualGuide: "shared details ".repeat(130) });
  expect(prompt.length).toBeLessThanOrEqual(2048);
  expect(prompt).toContain("Show prominently: paper boats, rainwater.");
  expect(prompt).toContain("Page 2 of 4");
});

it("uses the saved caption for older pages and a user correction replaces stale scene details", () => {
  expect(buildWatercolorPrompt({ ...scene, visualSpec: undefined })).toContain(scene.sceneCaption);
  const correction =
    "Two children crouch and release small paper boats into a stream of rainwater.";
  const prompt = buildWatercolorPrompt({ ...scene, imageCorrection: correction });
  expect(prompt).toContain("Scene action and required objects: " + correction);
  expect(prompt).not.toContain("Two children launch folded paper boats");
  expect(prompt).not.toContain(scene.visualGuide);
});

it("uses a saved Cinderella caption instead of a legacy cast, and sends a new edit to Cloudflare", async () => {
  const legacy = {
    ...scene,
    groundedVisuals: false,
    sceneCaption:
      "Cinderella's fairy godmother transforms her dress into a blue gown beside a pumpkin.",
    scenePrompt: "Two women in sarees pose with a child.",
    visualGuide: "Indian village; women in sarees and a grandchild.",
  };
  const prompt = buildWatercolorPrompt(legacy);
  expect(prompt).toContain(legacy.sceneCaption);
  expect(prompt).not.toMatch(/Indian|sarees|grandchild|posing/i);
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValue(Response.json({ success: true, result: { image: "/9j/AQIDBAUGBwgJ" } }));
  const cfg = readGeminiConfig({
    IMAGE_PROVIDER: "cloudflare",
    CLOUDFLARE_ACCOUNT_ID: "a".repeat(32),
    CLOUDFLARE_API_TOKEN: "test-token",
  });
  const correction =
    "Show Cinderella in a blue gown and her fairy godmother pointing a wand at the pumpkin.";
  await runGenerateSceneImage({ ...legacy, imageCorrection: correction }, cfg, fetcher);
  const sent = JSON.parse(String(fetcher.mock.calls[0]?.[1]?.body)).prompt as string;
  expect(sent).toContain(correction);
  expect(sent).not.toMatch(/Indian|sarees|grandchild|paper boats/i);
});

it("preserves an explicitly Indian setting and cultural details when the story calls for them", () => {
  const prompt = buildWatercolorPrompt({
    ...scene,
    visualSpec: {
      ...scene.visualSpec,
      setting: "A lane in a Karnataka village during the monsoon",
      cast: "Two children and their grandmother in an indigo sari",
    },
  });
  expect(prompt).toContain("Karnataka village");
  expect(prompt).toContain("indigo sari");
  expect(prompt).toContain("Show prominently: paper boats, rainwater.");
});

it("treats Hindi as spoken language and preserves a fairy tale setting through planning", async () => {
  const approved =
    "शाम को सिंड्रेला की कुटिया के बाहर परी ने उसकी पोशाक को नीले गाउन में बदल दिया।";
  const visualSpec = {
    cast: "Cinderella and her fairy godmother",
    action: "The fairy godmother transforms Cinderella's dress",
    objects: ["blue gown"],
    visibleCharacterIds: ["cinderella", "fairy"],
    characterCount: 2,
    framing: "Medium shot",
    sourceQuote: approved,
    objectQuotes: ["नीले गाउन"],
    setting: "Outside Cinderella's cottage",
    atmosphere: "Evening",
    continuity: "",
  };
  const plan = {
    title: "Cinderella",
    era: "Fairy tale",
    tags: ["Fairy tale"],
    visualGuide: "Cinderella wears a blue gown after the transformation.",
    characters: [
      { id: "cinderella", description: "Cinderella", sourceQuote: "सिंड्रेला" },
      { id: "fairy", description: "The fairy", sourceQuote: "परी" },
    ],
    scenes: Array.from({ length: 4 }, (_, index) => ({
      id: `scene-${index + 1}`,
      caption: visualSpec.action,
      originalCaption: "परी ने सिंड्रेला की पोशाक बदल दी।",
      startSec: index * 4,
      endSec: (index + 1) * 4,
      visualSpec,
    })),
  };
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(
      Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(plan) }] } }] }),
    );
  const result = await runGenerateStoryScenes(
    {
      approvedTranscript: approved,
      verbatimTranscript: approved,
      summary: approved,
      facts: [],
      segments: [],
      durationSec: 16,
      detectedLanguage: "Hindi",
      storyteller: "Family Elder",
    },
    readGeminiConfig({ GEMINI_API_KEY: "test-key" }),
    fetcher,
  );
  expect(result).toMatchObject({
    ok: true,
    data: {
      scenes: expect.arrayContaining([
        expect.objectContaining({
          imagePrompt: visualSpec.action,
          visualSpec: expect.objectContaining(visualSpec),
        }),
      ]),
    },
  });
  const sent = JSON.parse(String(fetcher.mock.calls[0]?.[1]?.body)).contents[0].parts[0]
    .text as string;
  expect(sent).toContain("Detected language: Hindi");
  expect(sent).toContain("Narration language never determines culture");

  const scenes = JSON.parse(String(fetcher.mock.calls[0]?.[1]?.body)).generationConfig
    .responseJsonSchema.properties.scenes;
  expect(scenes.minItems).toBe(4);
  expect(scenes).not.toHaveProperty("maxItems");
  expect(sent).toContain("4 to 12 chronological drawable pages");
  expect(sent).not.toContain("Indian watercolor storybook plan");
});

it("shares the same paper and pigment art direction across every page", () => {
  const presets = Array.from(
    { length: 4 },
    (_, sceneIndex) =>
      buildWatercolorPrompt({
        sceneIndex,
        scenePrompt: "Rapunzel looks out a window",
        visualGuide: "",
      })
        .split("\n")
        .find((line) => line.includes("Style:"))
        ?.split("Style: ")[1],
  );
  expect(new Set(presets).size).toBe(1);
  expect(presets[0]).toContain("cold-pressed grain");
});

it("reuses only saved profiles visible on the current page", () => {
  const input = {
    ...scene,
    characterBible: [
      { id: "rapunzel", description: "Rapunzel", hair: "very long golden hair" },
      { id: "prince", description: "The prince" },
    ],
    visualSpec: { ...scene.visualSpec, cast: "Rapunzel only", visibleCharacterIds: ["rapunzel"] },
  };
  const first = buildWatercolorPrompt({ ...input, sceneIndex: 0 });
  const fourth = buildWatercolorPrompt({ ...input, sceneIndex: 3 });
  expect(first).toContain("Same illustrator, same sitting");
  expect(first).toContain("Persistent visible character designs: Rapunzel, very long golden hair");
  expect(first).not.toContain("The prince");
  expect(fourth.replace("Page 4", "Page 1")).toBe(first);
});
