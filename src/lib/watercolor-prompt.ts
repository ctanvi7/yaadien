import type { SceneVisualSpec, StoryArtBible, StoryCharacter } from "./gemini-types";

const PROMPT_LIMIT = 2048;
export const YAADEIN_ART_BIBLE: StoryArtBible = {
  styleName: "Dreamy watercolor, hand-painted on textured ivory paper",
  mediumDescription: "Transparent pigment washes",
  paperTexture: "warm cold-pressed grain",
  brushBehavior: "soft blooms and feathered edges",
  lineworkStyle: "delicate pencil contours",
  lightingStyle: "luminous light and gentle shadows",
  paletteDirection: "harmonious muted colors, preserving stated colors and weather",
  faceStyle: "expressive painted faces and graceful proportions",
  backgroundStyle: "soft atmospheric depth",
  compositionStyle: "elegant picture-book composition with clear action and objects",
  moodKeywords: "poetic, tender, nostalgic",
  qualityKeywords: "heirloom-quality, traditional watercolor",
  negativeStyleKeywords:
    "photorealism, CGI, glossy anime, vector art, stock-art look, synthetic rendering, harsh outlines, muddy colors, plastic skin, stiff anatomy, awkward hands, empty framing, visual clutter",
};

interface WatercolorInput {
  sceneIndex: number;
  sceneCount?: number;
  scenePrompt: string;
  sceneCaption?: string | undefined;
  visualGuide: string;
  visualSpec?: SceneVisualSpec | undefined;
  imageCorrection?: string | undefined;
  groundedVisuals?: boolean | undefined;
  artBible?: StoryArtBible | undefined;
  characterBible?: StoryCharacter[] | undefined;
}

export function describeCharacter(character: StoryCharacter) {
  return [
    character.description,
    character.ageGroup,
    character.gender,
    character.hair,
    character.clothing,
    character.identityCues,
  ]
    .filter(Boolean)
    .join(", ");
}

function visibleProfiles(input: WatercolorInput) {
  const spec = input.groundedVisuals ? input.visualSpec : undefined;
  if (!spec || input.imageCorrection?.trim()) return "";
  if (input.characterBible?.length && spec.visibleCharacterIds) {
    const ids = new Set(spec.visibleCharacterIds);
    return input.characterBible
      .filter((character) => ids.has(character.id))
      .map(describeCharacter)
      .join("; ");
  }
  return spec.castGuide ?? input.visualGuide;
}

export function describeWatercolorPrompt(input: WatercolorInput) {
  return {
    source: input.imageCorrection
      ? "edited-description"
      : input.visualSpec && input.groundedVisuals
        ? input.visualSpec.objectQuotes
          ? "structured-scene"
          : "grounded-fallback"
        : input.sceneCaption
          ? "scene-caption"
          : "scene-description",
    styleName: (input.artBible ?? YAADEIN_ART_BIBLE).styleName,
    castGuide: visibleProfiles(input),
    continuityIncluded: true,
    sharedGuideUsed: Boolean(visibleProfiles(input).trim()),
  };
}

function shotType(framing?: string) {
  if (/close[ -]?up/i.test(framing ?? "")) return "Close-up";
  if (/wide|establishing/i.test(framing ?? "")) return "Wide establishing shot";
  return "Medium shot";
}

function styleBlock(bible: StoryArtBible) {
  return `Style: ${bible.styleName}. ${[
    bible.mediumDescription,
    bible.paperTexture,
    bible.brushBehavior,
    bible.lineworkStyle,
    bible.lightingStyle,
    bible.paletteDirection,
    bible.faceStyle,
    bible.backgroundStyle,
    bible.compositionStyle,
    bible.moodKeywords,
    bible.qualityKeywords,
  ].join("; ")}.`;
}

export function buildWatercolorPrompt(input: WatercolorInput) {
  const correction = input.imageCorrection?.trim();
  const spec = input.groundedVisuals && !correction ? input.visualSpec : undefined;
  const art = input.artBible ?? YAADEIN_ART_BIBLE;
  const intro = [
    "Same illustrator, same sitting: keep brushwork, faces, hair, costumes, palette and recurring settings consistent across pages.",
    `Page ${input.sceneIndex + 1}${input.sceneCount ? ` of ${input.sceneCount}` : ""}.`,
    spec && `On-screen cast only: ${spec.cast}`,
  ]
    .filter(Boolean)
    .join("\n");
  const core = correction
    ? [`Scene action and required objects: ${correction.slice(0, 600)}`]
    : spec
      ? [
          `Primary action: ${spec.action}`,
          spec.objects.length && `Show prominently: ${spec.objects.slice(0, 3).join(", ")}.`,
          spec.appearanceFocus && `Essential appearance: ${spec.appearanceFocus.slice(0, 160)}`,
        ]
      : [
          `Depict this scene’s action and make its objects visible: ${(input.sceneCaption ?? input.scenePrompt).slice(0, 600)}`,
        ];
  const exclusions = `Exclusions: No unrelated characters, animals or props, invented cultural clothing, unsupported modern fashion, generic fantasy tropes, text, watermarks or poster layout. Avoid ${art.negativeStyleKeywords}.${
    /hair uncovered/i.test(spec?.appearanceFocus ?? "")
      ? " No headscarf, hijab, veil, or other covering hiding the essential hair."
      : ""
  }`;
  const actions = core.filter(Boolean).join("\n");
  const styleBudget = PROMPT_LIMIT - intro.length - actions.length - exclusions.length - 4;
  const ending = [styleBlock(art).slice(0, Math.max(0, styleBudget)), exclusions].join("\n");
  const sections = [
    spec?.setting && `Setting: ${spec.setting}`,
    `Shot type: ${shotType(spec?.framing)}. Keep main characters prominent.`,
    spec?.framing && `Framing: ${spec.framing}`,
    spec?.mood && `Mood: ${spec.mood}`,
    spec?.colorHints && `Color: ${spec.colorHints}`,
    spec?.atmosphere && `Atmosphere: ${spec.atmosphere}`,
    spec?.mustKeepVisible && `Keep visible: ${spec.mustKeepVisible}`,
    spec?.continuity && `Scene continuity: ${spec.continuity}`,
    spec?.mustAvoid && `Avoid in this scene: ${spec.mustAvoid}`,
  ];
  const guide = visibleProfiles(input).trim();
  const remaining = Math.max(0, PROMPT_LIMIT - intro.length - actions.length - ending.length - 4);
  const cast =
    guide && remaining > 45
      ? `Persistent visible character designs: ${guide}`.slice(
          0,
          Math.min(440, Math.floor(remaining / 2)),
        )
      : "";
  const supporting = sections
    .filter(Boolean)
    .join("\n")
    .slice(0, remaining - cast.length);
  return [intro, cast, actions, supporting, ending].filter(Boolean).join("\n");
}
