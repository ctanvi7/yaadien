import { expect, it, vi } from "vitest";
import { sceneVisualSpecSchema } from "@/lib/gemini-types";
import { readGeminiConfig, runGenerateSceneImage } from "@/lib/gemini.server";
import { buildWatercolorPrompt } from "@/lib/watercolor-prompt";

const scene = {
  storyTitle: "Paper boats",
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
  expect(prompt.split("\n").slice(0, 3)).toEqual([
    "Primary action: Two children launch folded paper boats in rainwater",
    "Show prominently: paper boats, rainwater.",
    "On-screen cast only: Exactly two children in blue and yellow raincoats",
  ]);
  expect(prompt).toContain(scene.visualGuide);
  expect(prompt).toContain("Dreamy, muted Indian family storybook watercolor");
  expect(prompt).not.toContain("posing");
});

it("keeps every essential object when a long continuity guide fills the prompt budget", () => {
  const prompt = buildWatercolorPrompt({ ...scene, visualGuide: "shared details ".repeat(130) });
  expect(prompt.length).toBeLessThanOrEqual(2048);
  expect(prompt).toContain("Show prominently: paper boats, rainwater.");
  expect(prompt).toContain("Page 2 of 4");
});

it("uses the saved caption for older pages and a user correction replaces stale scene details", () => {
  expect(buildWatercolorPrompt({ ...scene, visualSpec: undefined }).split("\n")[0]).toContain(
    scene.sceneCaption,
  );
  const correction =
    "Two children crouch and release small paper boats into a stream of rainwater.";
  const prompt = buildWatercolorPrompt({ ...scene, imageCorrection: correction });
  expect(prompt.split("\n")[0]).toBe("Scene action and required objects: " + correction);
  expect(prompt).not.toContain("Two children launch folded paper boats");
  expect(prompt).toContain(scene.visualGuide);
});
