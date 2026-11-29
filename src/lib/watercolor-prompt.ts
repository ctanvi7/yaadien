import type { SceneVisualSpec } from "./gemini-types";

const PROMPT_LIMIT = 2048;
const ART_DIRECTION =
  "Dreamy watercolor with a muted palette, aged ivory paper, soft washes, and delicate pencil contours. One clear composition; no additional figures, text, or watermarks.";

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
            ...(["setting", "atmosphere", "framing", "continuity"] as const).filter(
              (key) => spec[key],
            ),
          ]
        : [input.sceneCaption ? "sceneCaption" : "scenePrompt"],
    sharedGuideUsed: Boolean(spec && !correction && (spec.castGuide ?? input.visualGuide).trim()),
    legacyFieldsIgnored:
      !input.groundedVisuals && Boolean(input.visualSpec || input.visualGuide.trim()),
  };
}

export function buildWatercolorPrompt(input: WatercolorInput) {
  const spec = input.groundedVisuals ? input.visualSpec : undefined;
  const correction = input.imageCorrection?.trim();
  const lines = correction
    ? [`Scene action and required objects: ${correction.slice(0, 600)}`]
    : spec
      ? [
          `Primary action: ${spec.action}`,
          spec.objects.length ? `Show prominently: ${spec.objects.join(", ")}.` : "",
          `On-screen cast only: ${spec.cast}`,
          spec.setting && `Setting: ${spec.setting}`,
          spec.atmosphere && `Time and atmosphere: ${spec.atmosphere}`,
          spec.framing && `Framing: ${spec.framing}`,
          spec.continuity && `Continuity: ${spec.continuity}`,
        ].filter(Boolean)
      : [
          `Depict this scene's action and make its objects visible: ${(input.sceneCaption ?? input.scenePrompt).slice(0, 1100)}`,
        ];

  const lead = lines.join("\n");
  const direction = `Page ${input.sceneIndex + 1} of 4. ${ART_DIRECTION}`;
  const continuityLead = "Continuity for this scene’s cast and setting only: ";
  const budget = PROMPT_LIMIT - lead.length - direction.length - continuityLead.length - 2;
  const guide =
    spec && !correction
      ? (spec.castGuide ?? input.visualGuide).trim().slice(0, Math.max(0, budget))
      : "";
  return [lead, guide ? continuityLead + guide : "", direction].filter(Boolean).join("\n");
}
