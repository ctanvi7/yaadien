import { expect, it } from "vitest";
import { scenePlanPayloadSchema } from "@/lib/gemini-types";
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
  missing.scenes[0]!.imagePrompt = "Two children stand beside rainwater";
  expect(checkStoryboard(missing, transcript)).toBeNull();
  const invented = makePlan();
  invented.scenes[0]!.visualSpec!.objects.push("pumpkin");
  invented.scenes[0]!.visualSpec!.objectQuotes!.push("rainwater");
  invented.scenes[0]!.imagePrompt += " beside a pumpkin";
  expect(checkStoryboard(invented, transcript)).toBeNull();
});
