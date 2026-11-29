import type { SceneVisualSpec } from "./gemini-types";

const PROMPT_LIMIT = 2048;
export const YAADEIN_DREAMY_WATERCOLOR =
  "Dreamy watercolor, hand-painted on textured ivory paper. Transparent pigment washes on cold-pressed grain, delicate pencil contours, soft pigment blooms and feathered edges. Ivory and soft earth neutrals with harmonious scene accents, luminous highlights and gentle shadows, nuanced faces and atmospheric depth. Preserve the scene’s stated colors, light and weather.";
const COMPOSITION =
  "Keep the main characters prominent, the action easy to read, and essential objects clearly visible. Use the frame fully.";
const EXCLUSIONS =
  "No unrelated characters or animals, anachronistic objects, invented cultural clothing, text or watermarks. Avoid harsh outlines, muddy colors, anime, vector art, 3D and photorealism.";

interface WatercolorInput {
  sceneIndex: number;
  scenePrompt: string;
  sceneCaption?: string | undefined;
  visualGuide: string;
  visualSpec?: SceneVisualSpec | undefined;
  imageCorrection?: string | undefined;
  groundedVisuals?: boolean | undefined;
}

export function describeWatercolorPrompt(input: WatercolorInput) {
  const correction = input.imageCorrection?.trim();
  const spec = input.groundedVisuals ? input.visualSpec : undefined;
  return {
    source: correction
      ? "edited-description"
      : spec
        ? "structured-scene"
        : input.sceneCaption
          ? "scene-caption"
          : "scene-description",
    fields: correction
      ? ["imageCorrection"]
      : spec
        ? [
            "action",
            ...(spec.objects.length ? ["objects"] : []),
            "cast",
            ...(
              ["setting", "atmosphere", "framing", "continuity", "appearanceFocus"] as const
            ).filter((key) => spec[key]),
          ]
        : [input.sceneCaption ? "sceneCaption" : "scenePrompt"],
    sharedGuideUsed: Boolean(spec && !correction && (spec.castGuide ?? input.visualGuide).trim()),
    legacyFieldsIgnored:
      !input.groundedVisuals && Boolean(input.visualSpec || input.visualGuide.trim()),
  };
}

function shotType(framing?: string) {
  if (/close[ -]?up/i.test(framing ?? "")) return "Close-up";
  if (/wide|establishing/i.test(framing ?? "")) return "Wide establishing shot";
  return "Medium shot";
}

export function buildWatercolorPrompt(input: WatercolorInput) {
  const spec = input.groundedVisuals ? input.visualSpec : undefined;
  const correction = input.imageCorrection?.trim();
  const appearance = !correction ? spec?.appearanceFocus : undefined;
  const mustShowUncoveredHair = /hair uncovered/i.test(appearance ?? "");
  const core = correction
    ? [`Scene action and required objects: ${correction.slice(0, 600)}`]
    : spec
      ? [
          `On-screen cast only: ${spec.cast}`,
          appearance && `Essential appearance: ${appearance}`,
          `Primary action: ${spec.action}`,
          spec.objects.length ? `Show prominently: ${spec.objects.join(", ")}.` : "",
        ]
      : [
          `Depict this scene's action and make its objects visible: ${(input.sceneCaption ?? input.scenePrompt).slice(0, 900)}`,
        ];
  const framing = !correction ? spec?.framing : undefined;
  const composition = `Shot type: ${shotType(framing)}. ${COMPOSITION}`;
  const style = `Style: ${YAADEIN_DREAMY_WATERCOLOR}`;
  const exclusions = `Exclusions: ${EXCLUSIONS}${mustShowUncoveredHair ? " No headscarf, hijab, veil, or other covering hiding the essential hair." : ""}`;
  const lead = [...core.filter(Boolean), composition].join("\n");
  const tail = `Page ${input.sceneIndex + 1} of 4. ${style}\n${exclusions}`;
  const budget = Math.max(0, PROMPT_LIMIT - lead.length - tail.length - 2);
  const supporting =
    spec && !correction
      ? [
          spec.setting && `Setting: ${spec.setting}`,
          spec.atmosphere && `Time and atmosphere: ${spec.atmosphere}`,
          (spec.castGuide ?? input.visualGuide).trim() &&
            `Continuity for this scene’s cast and setting only: ${(spec.castGuide ?? input.visualGuide).trim()}`,
          framing && `Framing: ${framing}`,
          spec.continuity && `Continuity: ${spec.continuity}`,
        ]
          .filter(Boolean)
          .join("\n")
          .slice(0, budget)
      : "";
  return [lead, supporting, tail].filter(Boolean).join("\n");
}
