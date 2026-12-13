import { MIN_STORY_SCENES, MAX_STORY_SCENES } from "./story-limits";
import { describeCharacter } from "./watercolor-prompt";
import type { ScenePlanPayload } from "./gemini-types";

const string = { type: "string" };
const array = (items: object, maxItems?: number) => ({
  type: "array",
  items,
  ...(maxItems === undefined ? {} : { maxItems }),
});
const record = (properties: Record<string, object>, optional: string[] = []) => ({
  type: "object",
  properties,
  required: Object.keys(properties).filter((key) => !optional.includes(key)),
});

export const storyboardResponseSchema = record({
  title: string,
  era: string,
  tags: array(string, 5),
  visualGuide: string,
  characters: array(
    record(
      {
        id: string,
        description: string,
        sourceQuote: string,
        ageGroup: string,
        gender: string,
        hair: string,
        clothing: string,
        identityCues: string,
      },
      ["ageGroup", "gender", "hair", "clothing", "identityCues"],
    ),
    12,
  ),
  // Gemini expands bounded arrays into grammar states. The full 12-page
  // schema exceeds its serving limit, so enforce the ceiling in both Zod schemas.
  scenes: {
    ...array(
      record({
        id: string,
        caption: string,
        originalCaption: string,
        startSec: { type: "number" },
        endSec: { type: "number" },
        visualSpec: record(
          {
            cast: string,
            action: string,
            objects: array(string, 3),
            setting: string,
            atmosphere: string,
            continuity: string,
            framing: string,
            characterCount: { type: ["integer", "null"] },
            visibleCharacterIds: array(string, 12),
            sourceQuote: string,
            objectQuotes: array(string, 3),
            mood: string,
            colorHints: string,
            mustKeepVisible: string,
            mustAvoid: string,
          },
          ["mood", "colorHints", "mustKeepVisible", "mustAvoid"],
        ),
      }),
    ),
    minItems: MIN_STORY_SCENES,
  },
});

export const STORYBOARD_DIRECTION = [
  `Plan ${MIN_STORY_SCENES} to ${MAX_STORY_SCENES} chronological drawable pages. Choose natural visual beats from meaningful actions, changes of people, place or time and narrative turning points. Group related details. Use transcript length and audio duration for pacing only. Give distinct events separate pages. For brief memories use the minimum: establish the people, show the setting, focus on the action and close on a detail of the same moment. Vary framing while reusing literal evidence. Never invent an event, reaction or person to fill a page.`,
  "The approved transcript is the sole authority on people, relationships, ages, clothes, locations, objects and events. Narration language never determines culture, clothing, or ethnicity. Keep visual facts neutral where the transcript is silent.",
  "Storyboard what is physically visible. Give each page one clear verb and choose a close-up, medium, or establishing shot. Keep the action and essential objects large and clearly visible, with little empty space. Include 1–3 essential visible objects when supported (otherwise an empty list), and only the cast present in this moment. Skip vague emotional summaries. Keep watercolor style out of all fields.",
  "Build a character bible once: stable IDs, identity description (140 chars), ageGroup and gender (60 chars each), and hair, clothing and identityCues (100 chars each). Quote the approved passage supporting those details in sourceQuote. Omit unsupported appearance fields; never guess clothing, coverings, ages or gender. Use only visible IDs on each page and null for unknown characterCount.",
  "Each visualSpec must include a literal sourceQuote grounding its action and one verbatim objectQuotes entry per object, in order. Keep culturally specific terms when explicitly named. cast <=300 chars, action <=280, objects <=70 each, setting/continuity <=180, atmosphere/framing <=140.",
  "Write ALL visual fields and character profiles in concise concrete English, interpreting the approved original-language transcript directly. Preserve proper names by transliteration and authentic cultural details. Preserve literal evidence quotes and originalCaption in the source language. caption is an English subtitle; originalCaption uses the spoken language. Use empty strings for unstated setting or atmosphere. Times cover the full audio; timing windows only help position scenes.",
  "Optional concise English visual notes: mood, colorHints, mustKeepVisible, mustAvoid. Preserve explicit color and weather; omit unsupported appearance, props and geography. These notes should reinforce grounded details, with no new facts.",
  "Examples of evidence → visible scene (illustrative only; never copy these facts into another story):",
  'Hindi fairy tale: "यूरोप के एक महल के बाहर परी ने सिंड्रेला को नीला गाउन दिया।" → The fairy hands Cinderella a blue gown outside a European palace. Cast: fairy and Cinderella, count 2; object: blue gown; medium shot of the handoff. Europe is explicit here.',
  'Kannada memory: "ಕರ್ನಾಟಕದಲ್ಲಿ ಮಳೆ ಬೀಳುವಾಗ ಅಜ್ಜಿ ಸೀರೆಯಲ್ಲಿ ಜಗುಲಿಯ ಮೇಲೆ ಚಹಾ ಸುರಿಸಿದರು." → Grandmother in a sari pours tea on a veranda in Karnataka, rain beyond it. Cast: grandmother only; object: tea; frame her hands and the veranda.',
  'Fairy tale: "The young woman Rapunzel lets very long golden hair down from the tower and the prince climbs it." → Medium shot of the prince climbing Rapunzel’s very long golden hair from the tower window. Keep her hair visible and unobstructed. Leave clothing unspecified.',
  'English/Hindi: "Two children ने rainwater में paper boats छोड़ीं।" → Two children release paper boats into rainwater. Cast: exactly two children; objects: paper boats, rainwater; low shot with both hands and the boats in frame. Leave ages, outfits, and geography unspecified.',
].join("\n");

const normalize = (value: string) =>
  value.normalize("NFC").replace(/\s+/g, " ").trim().toLowerCase();
const statedCounts: Record<string, number> = {
  no: 0,
  zero: 0,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
};

// High-signal motifs from the examples. This is a narrow check, not a translation engine.
const exampleMotifs = [
  { depiction: /\b(?:saris?|sarees?)\b/i, evidence: /\b(?:saris?|sarees?)\b|साड़ी|साडी|ಸೀರೆ/iu },
  {
    depiction: /\b(?:hijabs?|headscarves|headscarfs?|veils?|head coverings?)\b/i,
    evidence:
      /\b(?:hijabs?|headscarves|headscarfs?|veils?|head coverings?)\b|हिजाब|घूंघट|दुपट्टा|ಹಿಜಾಬ್|ಮುಸುಕು/iu,
  },
  { depiction: /\bpumpkins?\b/i, evidence: /\bpumpkins?\b|कद्दू|ಕುಂಬಳಕಾಯಿ/iu },
  {
    depiction: /\bpaper boats?\b/i,
    evidence: /\bpaper boats?\b|कागज़?.{0,12}नाव|ಕಾಗದದ.{0,12}ದೋಣಿ/iu,
  },
];

function hasUnsupportedMotif(description: string, source: string) {
  return exampleMotifs.some(
    ({ depiction, evidence }) => depiction.test(description) && !evidence.test(source),
  );
}

export function checkStoryboard(
  plan: ScenePlanPayload,
  transcript: string,
): ScenePlanPayload | null {
  const source = normalize(transcript);
  const grounded = (quote: string | undefined) =>
    Boolean(quote?.trim() && source.includes(normalize(quote)));
  if (!plan.characters || plan.characters.some((character) => !grounded(character.sourceQuote)))
    return null;
  const cast = new Map(
    plan.characters.map((character) => {
      const profile = describeCharacter(character);
      return [character.id, profile] as const;
    }),
  );
  if ([...cast.values()].some((profile) => hasUnsupportedMotif(profile, source))) return null;
  if (cast.size !== plan.characters.length) return null;

  const scenes = [];
  for (const scene of plan.scenes) {
    const spec = scene.visualSpec;
    if (!spec || !grounded(spec.sourceQuote) || !spec.action.trim() || !spec.framing?.trim())
      return null;
    const ids = spec.visibleCharacterIds;
    if (!ids || new Set(ids).size !== ids.length || ids.some((id) => !cast.has(id))) return null;
    if (
      spec.characterCount === undefined ||
      (spec.characterCount !== null && spec.characterCount !== ids.length)
    )
      return null;
    const count =
      /\b(exactly\s+)?(no|zero|one|two|three|four|five|six|\d+)\s+(people|characters|children|women|men|girls|boys|adults)\b/i.exec(
        spec.cast,
      );
    const castCount = count?.[2]?.toLowerCase();
    if (
      castCount &&
      spec.characterCount !== null &&
      (statedCounts[castCount] ?? Number(castCount)) !== spec.characterCount
    )
      return null;
    if (
      !spec.objectQuotes ||
      spec.objects.length > 3 ||
      spec.objects.length !== spec.objectQuotes.length
    )
      return null;
    if (spec.objectQuotes.some((quote) => !grounded(quote))) return null;
    if (
      hasUnsupportedMotif(
        [
          spec.cast,
          spec.action,
          spec.setting,
          spec.continuity,
          spec.framing,
          spec.mood,
          spec.colorHints,
          spec.mustKeepVisible,
          scene.imagePrompt,
        ].join(" "),
        source,
      )
    )
      return null;
    if (
      spec.objects.some((object, index) =>
        hasUnsupportedMotif(object, spec.objectQuotes?.[index] ?? ""),
      )
    )
      return null;
    if (
      /[\u0900-\u097f\u0c80-\u0cff]/u.test(
        [
          spec.cast,
          spec.action,
          ...spec.objects,
          spec.setting,
          spec.framing,
          spec.mood,
          spec.colorHints,
          spec.mustKeepVisible,
          spec.mustAvoid,
          spec.atmosphere,
          spec.continuity,
          scene.imagePrompt,
          ...ids.map((id) => cast.get(id)),
        ].join(" "),
      )
    )
      return null;
    const visibleProfiles = ids.map((id) => cast.get(id)).join("; ");
    const visibleAction = `${spec.action} ${scene.imagePrompt}`;
    // Hair that performs the story action must be shown, regardless of artistic styling.
    const hairIsEssential =
      /\b(?:climb\w*|lower\w*|let\w*|hang\w*|flow\w*)\b/i.test(visibleAction) &&
      /\bhair\b/i.test(visibleAction);
    const visibleHair = hairIsEssential
      ? [
          ...new Set(
            ids
              .map((id) => plan.characters?.find((character) => character.id === id)?.hair)
              .filter(
                (hair) =>
                  hair &&
                  (/\blong\b/i.test(hair) ||
                    visibleAction.toLowerCase().includes(hair.toLowerCase())),
              ),
          ),
        ].join("; ")
      : "";
    const hasCoveringInScene = /\b(?:hijab|headscarf|veil|head covering|hood)\b/i.test(
      `${spec.cast} ${spec.action} ${visibleProfiles} ${source}`,
    );
    scenes.push({
      ...scene,
      visualSpec: {
        ...spec,
        castGuide: visibleProfiles.slice(0, 600),
        ...(hairIsEssential
          ? {
              appearanceFocus:
                `Keep ${visibleHair || "the hair used in the action"} fully visible and unobstructed${hasCoveringInScene ? "." : "; hair uncovered."}`.slice(
                  0,
                  220,
                ),
            }
          : {}),
      },
    });
  }
  // Repeated perspectives of a short event must stay together. Ambiguous
  // quotes (e.g. repeated dialogue) cannot safely anchor a reorder.
  const offsets = new Map(
    scenes.map((scene) => {
      const quote = normalize(scene.visualSpec.sourceQuote!);
      return [
        scene,
        source.indexOf(quote) === source.lastIndexOf(quote) ? source.indexOf(quote) : -1,
      ] as const;
    }),
  );
  if ([...offsets.values()].every((offset) => offset >= 0))
    scenes.sort((a, b) => offsets.get(a)! - offsets.get(b)!);
  return { ...plan, scenes };
}
