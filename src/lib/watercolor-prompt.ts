import type { SceneVisualSpec } from "./gemini-types";

const PROMPT_LIMIT = 2048;
const ART_DIRECTION =
  "Dreamy, muted Indian family storybook watercolor, aged ivory paper, soft washes, and delicate pencil contours. One clear composition; no additional figures, text, or watermarks.";

export function buildWatercolorPrompt(input: {
  sceneIndex: number;
  scenePrompt: string;
  sceneCaption?: string | undefined;
  visualGuide: string;
  visualSpec?: SceneVisualSpec | undefined;
  imageCorrection?: string | undefined;
}) {
  const spec = input.visualSpec;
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
          spec.continuity && `Continuity: ${spec.continuity}`,
        ].filter(Boolean)
      : [
          `Depict this scene's action and make its objects visible: ${(input.sceneCaption ?? input.scenePrompt).slice(0, 1100)}`,
        ];

  const lead = lines.join("\n");
  const direction = `Page ${input.sceneIndex + 1} of 4. ${ART_DIRECTION}`;
  const continuityLead = "Shared guide for people already shown in this scene only: ";
  const budget = PROMPT_LIMIT - lead.length - direction.length - continuityLead.length - 2;
  const guide = input.visualGuide.trim().slice(0, Math.max(0, budget));
  return [lead, guide ? continuityLead + guide : "", direction].filter(Boolean).join("\n");
}
