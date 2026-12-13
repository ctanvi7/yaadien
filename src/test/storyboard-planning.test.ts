import { expect, it } from "vitest";
import { providerScenePlanPayloadSchema, scenePlanPayloadSchema } from "@/lib/gemini-types";
import { checkStoryboard, STORYBOARD_DIRECTION } from "@/lib/storyboard-planning";
import { buildWatercolorPrompt } from "@/lib/watercolor-prompt";

const transcript =
  "ಕನ್ನಡ: ಕರ್ನಾಟಕದ ಮಳೆಯಲ್ಲಿ ಅಜ್ಜಿ ಸೀರೆಯಲ್ಲಿ ನಿಂತಿದ್ದರು. Two children ने rainwater में paper boats छोड़ीं।";
function makePlan() {
  return scenePlanPayloadSchema.parse({
    title: "Rainwater",
    era: "Childhood",
    tags: ["Monsoon"],
    visualGuide: "Grandmother in a sari, two children with paper boats",
    characters: [
      { id: "grandmother", description: "Grandmother in a sari", sourceQuote: "ಅಜ್ಜಿ ಸೀರೆಯಲ್ಲಿ" },
      { id: "child-a", description: "First child", sourceQuote: "Two children" },
      { id: "child-b", description: "Second child", sourceQuote: "Two children" },
    ],
    scenes: Array.from({ length: 4 }, (_, index) => ({
      id: `scene-${index}`,
      startSec: index,
      endSec: index + 1,
      caption: "Two children release paper boats into rainwater",
      originalCaption: "Two children ने rainwater में paper boats छोड़ीं।",
      imagePrompt: "Two children release paper boats into rainwater",
      visualSpec: {
        cast: "Two children",
        characterCount: 2,
        action: "Two children release paper boats into rainwater",
        objects: ["paper boats", "rainwater"],
        setting: "Karnataka in the rain",
        atmosphere: "",
        continuity: "",
        framing: "Low shot with both hands in frame",
        visibleCharacterIds: ["child-a", "child-b"],
        sourceQuote: "Two children ने rainwater में paper boats छोड़ीं",
        objectQuotes: ["paper boats", "rainwater"],
      },
    })),
  });
}

it("groups alternating perspectives by unambiguous transcript evidence", () => {
  const plan = makePlan();
  for (const i of [0, 2]) plan.scenes[i]!.visualSpec!.sourceQuote = "paper boats";
  expect(checkStoryboard(plan, transcript)?.scenes.map((s) => s.id)).toEqual([
    "scene-1",
    "scene-3",
    "scene-0",
    "scene-2",
  ]);
});
it("scopes the stable guide to visible characters and retains a grounded mixed-language monsoon scene", () => {
  const result = checkStoryboard(makePlan(), transcript);
  expect(result).not.toBeNull();
  const [first, second] = result!.scenes;
  expect(first?.visualSpec?.castGuide).toBe("First child; Second child");
  expect(second?.visualSpec?.castGuide).toBe(first?.visualSpec?.castGuide);
  const prompt = buildWatercolorPrompt({
    groundedVisuals: true,
    sceneIndex: 0,
    scenePrompt: first!.imagePrompt,
    visualSpec: first!.visualSpec,
    visualGuide: result!.visualGuide,
  });
  expect(prompt).toContain("Show prominently: paper boats, rainwater.");
  expect(prompt).toContain("Karnataka in the rain");
  expect(prompt).toContain("Framing: Low shot");
  expect(prompt).not.toMatch(/grandmother|sari/i);
  expect(STORYBOARD_DIRECTION).toContain("European palace");
});

it("rejects a contradictory count, unknown cast ID, and empty action", () => {
  for (const bad of [
    { characterCount: 3 },
    { visibleCharacterIds: ["child-a", "stranger"] },
    { action: " " },
  ]) {
    const plan = makePlan();
    Object.assign(plan.scenes[0]!.visualSpec!, bad);
    expect(checkStoryboard(plan, transcript)).toBeNull();
  }
});

it("rejects missing objects and unsupported additions without inventing replacements", () => {
  const missing = makePlan();
  missing.scenes[0]!.visualSpec!.objectQuotes = ["rainwater"];
  expect(checkStoryboard(missing, transcript)).toBeNull();
  const invented = makePlan();
  invented.scenes[0]!.visualSpec!.objects.push("pumpkin");
  invented.scenes[0]!.visualSpec!.objectQuotes!.push("rainwater");
  invented.scenes[0]!.imagePrompt += " beside a pumpkin";
  expect(checkStoryboard(invented, transcript)).toBeNull();
});

it("builds a story-supported Rapunzel character bible and puts uncovered golden hair in frame", () => {
  const source =
    "The young woman Rapunzel lowers her very long golden hair from the tower. The prince climbs her hair.";
  const scene = {
    caption: "The prince climbs Rapunzel's very long golden hair from the tower",
    originalCaption: source,
    imagePrompt: "The prince climbs Rapunzel's very long golden hair at the tower",
    visualSpec: {
      cast: "Rapunzel and the prince",
      characterCount: 2,
      action: "The prince climbs Rapunzel's very long golden hair",
      objects: ["hair"],
      setting: "The tower",
      atmosphere: "",
      continuity: "",
      framing: "Medium shot of the climb",
      visibleCharacterIds: ["rapunzel", "prince"],
      sourceQuote: source,
      objectQuotes: ["very long golden hair"],
    },
  };
  const plan = scenePlanPayloadSchema.parse({
    ...makePlan(),
    visualGuide: "The tower and the long golden hair",
    characters: [
      {
        id: "rapunzel",
        description: "Rapunzel",
        ageGroup: "young adult",
        gender: "woman",
        hair: "very long golden hair",
        sourceQuote: "young woman Rapunzel lowers her very long golden hair",
      },
      { id: "prince", description: "The prince", sourceQuote: "The prince climbs her hair" },
    ],
    scenes: Array.from({ length: 4 }, (_, i) => ({
      ...scene,
      id: `scene-${i}`,
      startSec: i,
      endSec: i + 1,
    })),
  });
  const result = checkStoryboard(plan, source);
  expect(result).not.toBeNull();
  const spec = result?.scenes[0]?.visualSpec;
  expect(spec?.castGuide).toContain("Rapunzel, young adult, woman, very long golden hair");
  expect(spec?.appearanceFocus).toContain(
    "very long golden hair fully visible and unobstructed; hair uncovered",
  );
  const prompt = buildWatercolorPrompt({
    groundedVisuals: true,
    sceneIndex: 0,
    scenePrompt: scene.imagePrompt,
    visualGuide: "",
    visualSpec: spec,
  });
  expect(prompt).toContain("Primary action: The prince climbs");
  expect(prompt).toContain("No headscarf, hijab, veil");
  expect(prompt).toContain("Shot type: Medium shot");
  expect(prompt).toContain("main characters prominent");
  expect(prompt).toMatch(/transparent pigment washes; warm cold-pressed grain/i);
  expect(prompt).toContain("harsh outlines, muddy colors");
  expect(prompt.length).toBeLessThanOrEqual(2048);

  const person = plan.characters?.[0];
  if (!person) throw new Error("Missing fixture character");
  person.clothing = "a hijab";
  expect(checkStoryboard(plan, source)).toBeNull();
});

it("keeps headwear exclusions scene-specific and preserves supported clothing", () => {
  const scene = makePlan().scenes[0]!;
  const prompt = buildWatercolorPrompt({
    groundedVisuals: true,
    sceneIndex: 0,
    scenePrompt: scene.imagePrompt,
    visualSpec: {
      ...scene.visualSpec!,
      cast: "Grandmother in an indigo sari",
      framing: "Wide establishing shot",
    },
    visualGuide: "",
  });
  expect(prompt).toContain("Grandmother in an indigo sari");
  expect(prompt).toContain("No unrelated characters, animals or props");
  expect(prompt).toContain("invented cultural clothing");
  expect(prompt).toContain("Shot type: Wide establishing shot");
  expect(prompt).not.toContain("No headscarf");
});

it.each([1, 2, 3, 4, 5, 8, 12, 13])(
  "checks provider and internal bounds for %i scenes",
  (count) => {
    const plan = makePlan();
    plan.scenes = Array.from({ length: count }, (_, i) => ({ ...plan.scenes[0]!, id: String(i) }));
    for (const schema of [scenePlanPayloadSchema, providerScenePlanPayloadSchema])
      expect(schema.safeParse(plan).success).toBe(count >= 4 && count <= 12);
  },
);
