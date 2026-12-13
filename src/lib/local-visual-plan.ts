import { MIN_STORY_SCENES, MAX_STORY_SCENES } from "./story-limits";
import type { SceneVisualSpec, StoryCharacter } from "./gemini-types";

// This deliberately small vocabulary recognizes visible evidence, not story titles.
// Unknown actions or incompatible combinations remain placeholders.
export function localVisualSpec(beat: string): SceneVisualSpec | undefined {
  if (/\b(?:never|not|instead of)\b|नहीं|ಇಲ್ಲ/iu.test(beat)) return undefined;
  const text = beat.normalize("NFC");
  const has = (pattern: RegExp) => pattern.test(text);
  const rapunzel = has(/\bRapunzel\b|र[ैॅा]प(?:ुं|ं|न्|ुन)?ज[़]?ेल|र[ैॅा]पुंज़ल|ರಾಪುಂಜೆಲ್/iu);
  const prince = has(/\bprince\b|राजकुमार|ರಾಜಕುಮಾರ/iu);
  const cinderella = has(/\bCinderella\b|सिंड्रेला|ಸಿಂಡ್ರೆಲಾ/iu);
  const hair = has(/\bhair\b|बाल|ಕೂದಲು/iu);
  const golden = has(/\bgolden\b|सुनहर|ಚಿನ್ನದ/iu);
  const long = has(/\blong\b|लंब|लम्ब|ಉದ್ದ/iu);
  const tower = has(/\btower\b|मीनार|टावर|ಗೋಪುರ/iu);
  const window = has(/\bwindow\b|खिड़की|खिडकी|ಕಿಟಕಿ/iu);
  const meadow = has(/\b(?:meadow|field)\b|मैदान|ಹುಲ್ಲುಗಾವಲು|ಮೈದಾನ/iu);
  const hairDescription = [long && "long", golden && "golden", "hair"].filter(Boolean).join(" ");
  const towerDescription = [
    has(/\btall\b|ऊँच[ीेा]|ऊंच[ीेा]|ಎತ್ತರ/iu) && "tall",
    has(/\bstone\b|पत्थर|ಕಲ್ಲು/iu) && "stone",
    "tower",
  ]
    .filter(Boolean)
    .join(" ");
  const make = (
    cast: string,
    action: string,
    objects: string[],
    setting: string,
  ): SceneVisualSpec => ({
    cast,
    action,
    objects,
    setting,
    atmosphere: "",
    mood: "Quiet, tender picture-book storytelling",
    continuity: "",
    ...(rapunzel && hair && cast.includes("Rapunzel")
      ? { appearanceFocus: `Keep Rapunzel’s ${hairDescription} clearly visible.` }
      : {}),
    framing: "Medium shot",
    ...(beat.length <= 400 ? { sourceQuote: beat } : {}),
  });
  if (rapunzel && hair && tower && prince && has(/\bclimb\w*\b|चढ़|ಏರ/iu)) {
    return make(
      "Rapunzel and the prince",
      `The prince climbs the ${hairDescription} at the ${towerDescription}`,
      [hairDescription],
      towerDescription,
    );
  }
  if (rapunzel && hair && tower && has(/\blower\w*\b|लटका|नीचे छोड़|ಇಳಿಸ/iu)) {
    const below = prince && has(/\bbelow\b|नीचे|ಕೆಳಗೆ/iu);
    const sings = has(/\bsing\w*\b|गाती|गाते|गाना|गा रही|गीत|ಹಾಡು/iu);
    const listening = below && sings && has(/\bhear\w*\b|सुन|ಕೇಳು/iu);
    const opening = listening
      ? "The prince listens below the tower as "
      : below
        ? "The prince is below the tower as "
        : "";
    return make(
      below ? "Rapunzel and the prince" : "Rapunzel",
      `${opening}Rapunzel lowers her ${hairDescription}${sings ? " while singing" : ""}`,
      [hairDescription],
      towerDescription,
    );
  }
  if (rapunzel && hair && meadow && has(/\brun\w*\b|दौड़|ಓಡು/iu)) {
    const setting = has(/\bmeadow\b|घास|ಹುಲ್ಲುಗಾವಲು/iu) ? "meadow" : "field";
    return make(
      "Rapunzel",
      `Rapunzel runs through the ${setting} with her ${hairDescription}${has(/\bwind\b|हवा|ಗಾಳಿ/iu) ? " flowing in the wind" : ""}`,
      [hairDescription],
      setting,
    );
  }
  if (
    rapunzel &&
    hair &&
    tower &&
    window &&
    !prince &&
    has(
      /\balone\b|अकेली|ಒಬ್ಬಳೇ|\b(?:at|by|through) (?:the |a )?window\b|खिड़की (?:पर|से|के पास)|खिडकी (?:पर|से|के पास)/iu,
    )
  ) {
    const alone = has(/\balone\b|अकेली|ಒಬ್ಬಳೇ/iu);
    return make(
      alone ? "Rapunzel alone" : "Rapunzel",
      `Rapunzel appears${alone ? " alone" : ""} at the ${towerDescription} window with her ${hairDescription} clearly visible`,
      [hairDescription, "window"],
      towerDescription,
    );
  }
  if (cinderella) {
    const palace = has(/\b(?:palace|castle)\b|महल|ಅರಮನೆ/iu);
    const ballroom = has(/\bballroom\b|नृत्य कक्ष/iu);
    const setting = ballroom ? "Ballroom" : palace ? "Palace" : "";
    const slipper = has(/\bglass slippers?\b|क[ााँं]च की जूती|ಗಾಜಿನ ಚಪ್ಪಲಿ/iu);
    if (slipper && has(/\b(?:drops?|loses?|left behind)\b|जूती (?:गिर|छूट)|ಚಪ್ಪಲಿ ಬಿದ್ದ/iu)) {
      return make("Cinderella", "Cinderella loses a glass slipper", ["glass slipper"], setting);
    }
    if (slipper && has(/\b(?:puts on|wears|tries on)\b|पहन|ಧರಿಸ/iu)) {
      return make(
        prince ? "Cinderella and the prince" : "Cinderella",
        "Cinderella wears the glass slipper",
        ["glass slipper"],
        setting,
      );
    }
    if (prince && has(/\bdanc(?:es|ed|ing)\b|नाच|नृत्य|ನೃತ್ಯ/iu)) {
      return make("Cinderella and the prince", "Cinderella dances with the prince", [], setting);
    }
    if (
      palace &&
      has(/\b(?:arrives?|arrived|enters?|entered|reaches?|reached)\b|पहुँच|पहुंच|प्रवेश|ತಲುಪ/iu)
    ) {
      return make("Cinderella", "Cinderella arrives at the palace", [], setting);
    }
  }
  if (
    has(/\b(?:grandmother|ajji)\b|दादी|ಅಜ್ಜಿ/iu) &&
    has(/\btea\b|चाय|ಚಹಾ/iu) &&
    has(/\bpour\w*\b|उँडेल|डाल|ಸುರಿ/iu)
  ) {
    const veranda = has(/\bveranda\b|बरामद|ಜಗುಲಿ/iu);
    const sari = has(/\bsari\b|साड़ी|ಸೀರೆ/iu);
    return make(
      sari ? "Grandmother in a sari" : "Grandmother",
      "Grandmother pours tea",
      ["tea"],
      veranda ? "Veranda" : "",
    );
  }
  return undefined;
}

// For short, concrete English actions, retain the exact wording instead of
// guessing the narrator's age, relationships, surroundings or next action.
function shortMemorySpec(source: string): SceneVisualSpec | undefined {
  const known = localVisualSpec(source);
  if (known) return known;
  if (
    source.length > 280 ||
    !/^[\p{Script=Latin}\p{P}\p{Zs}\d]+$/u.test(source) ||
    /\b(?:never|not|instead of|without|no)\b|n['\u2019]t\b/i.test(source) ||
    !/\b(?:sat|sit|walked|ran|held|carried|carry|watched|told|read|played|cooked|baked|rode|danced|sang|hugged|smiled)\b/i.test(
      source,
    )
  )
    return undefined;
  return {
    cast: "Only the people described in the action",
    action: source,
    sourceQuote: source,
    objects: [],
    setting: "",
    atmosphere: "",
    continuity: "",
  };
}

// Keep the full evidence for each camera angle, even when a caption spans pages.
const shortShots = [
  "Wide establishing shot of the stated subjects",
  "Medium shot showing the stated setting",
  "Close-up of the described action",
  "Closing view of the same moment from another angle",
];

export function splitLocalStoryBeats(transcript: string, duration = 0): string[] {
  return planLocalVisualBeats(transcript, duration).map(({ caption }) => caption);
}

export function planLocalVisualBeats(transcript: string, duration: number) {
  const units = orderedUnits(transcript);
  if (units.length >= MIN_STORY_SCENES)
    return units.map((caption) => ({ caption, visualSpec: localVisualSpec(caption) }));

  // Audio-only saves may have no transcript. The caller supplies page labels.
  if (!units.length) units.push("");
  const words = units.map((unit) => unit.split(/\s+/));
  const counts = units.map(() => 1);
  const totalWords = words.reduce((sum, part) => sum + part.length, 0);
  // Pacing only influences dense speech with few sentence boundaries.
  const wordsPerPage = duration > totalWords ? 55 : 65;
  const target = Math.min(
    MAX_STORY_SCENES,
    Math.max(MIN_STORY_SCENES, Math.ceil(totalWords / wordsPerPage)),
  );
  for (let page = units.length; page < target; page++) {
    const largest = words.reduce(
      (best, part, i) =>
        part.length / counts[i]! > words[best]!.length / counts[best]! ? i : best,
      0,
    );
    counts[largest]!++;
  }

  let page = 0;
  return units.flatMap((source, i) => {
    const count = counts[i]!;
    const tokens = words[i]!;
    const spec = shortMemorySpec(source);
    // Hold a brief caption across shots if splitting would leave isolated words.
    const phrases = source.split(
      /\s+(?=(?:while|every|sat|then|during|after|before|beside|under|near|to my|on the|in the)\b)/i,
    );
    const parts = phrases.length >= count ? phrases : tokens;
    return Array.from({ length: count }, (_, j) => {
      const caption =
        parts === tokens && tokens.length < count * 2
          ? source
          : parts
              .slice(
                Math.floor((j * parts.length) / count),
                Math.floor(((j + 1) * parts.length) / count),
              )
              .join(" ");
      const framing = shortShots[page++ % shortShots.length]!;
      return { caption, visualSpec: spec && count > 1 ? { ...spec, framing } : spec };
    });
  });
}

function orderedUnits(transcript: string): string[] {
  const sentences = transcript.split(/(?<=[.!?])\s+|(?<=[।॥])\s*|(?:\r?\n)+/u);
  const units = (
    sentences.filter((unit) => unit.trim()).length < MIN_STORY_SCENES
      ? sentences.flatMap((unit) =>
          unit.split(/(?<=[,;])\s+|\s+(?=(?:then\b|फिर\s|इसके बाद\s|ನಂತರ\s))/iu),
        )
      : sentences
  )
    .map((unit) => unit.trim())
    .filter(Boolean);
  // Keep supporting descriptions with their action when only the combination
  // provides a complete local illustration.
  const beats: string[] = [];
  for (const unit of units) {
    const last = beats.at(-1);
    if (
      last &&
      last.length < 400 &&
      !localVisualSpec(unit) &&
      localVisualSpec(last + " " + unit) &&
      (!localVisualSpec(last) || /^(her |his |its |\u0909\u0938\u0915)/iu.test(unit))
    ) {
      beats[beats.length - 1] += " " + unit;
    } else beats.push(unit);
  }
  if (beats.length <= MAX_STORY_SCENES) return beats;
  const count = MAX_STORY_SCENES;
  if (units.length > 48)
    return Array.from({ length: count }, (_, index) =>
      units
        .slice(
          Math.floor((index * units.length) / count),
          Math.floor(((index + 1) * units.length) / count),
        )
        .join(" "),
    );
  const target = transcript.length / count;
  type Partition = { score: number; beats: string[] };
  let previous = new Map<number, Partition>([[0, { score: 0, beats: [] }]]);
  const drawable = units.map((unit) => Boolean(localVisualSpec(unit)));
  for (let page = 1; page <= count; page++) {
    const next = new Map<number, Partition>();
    for (const [from, partition] of previous) {
      let independent = 0;
      for (let to = from + 1; to <= units.length - (count - page); to++) {
        if (drawable[to - 1]) independent++;
        const beat = units.slice(from, to).join(" ");
        const visual = independent <= 1 && Boolean(localVisualSpec(beat));
        const score =
          partition.score +
          (visual ? 6 : 0) -
          Math.abs(beat.length - target) / target -
          Math.max(0, independent - 1) * 5;
        if (score > (next.get(to)?.score ?? -Infinity))
          next.set(to, { score, beats: [...partition.beats, beat] });
      }
    }
    previous = next;
  }
  return previous.get(units.length)!.beats;
}

// Local recognition never invents appearance. Carry an explicit hair detail
// across scenes only when every recognized description agrees.
export function buildLocalCharacterBible(
  scenes: readonly { visualSpec?: SceneVisualSpec | undefined }[],
) {
  const known = [
    ["rapunzel", "Rapunzel"],
    ["cinderella", "Cinderella"],
    ["prince", "The prince"],
  ] as const;
  return known.flatMap(([id, description]): StoryCharacter[] => {
    const appearing = scenes.filter(({ visualSpec }) => localCharacterVisible(id, visualSpec));
    if (!appearing.length) return [];
    const hair = new Set(
      appearing.flatMap(({ visualSpec }) =>
        id === "rapunzel"
          ? (visualSpec?.objects ?? []).filter((object) => /\bhair\b/i.test(object))
          : [],
      ),
    );
    const onlyHair = hair.size === 1 ? [...hair][0] : undefined;
    return [{ id, description, ...(onlyHair ? { hair: onlyHair } : {}) }];
  });
}

function localCharacterVisible(id: string, spec?: SceneVisualSpec) {
  if (!spec) return false;
  if (id === "rapunzel") return /\bRapunzel\b/i.test(spec.cast);
  if (id === "cinderella") return /\bCinderella\b/i.test(spec.cast);
  return id === "prince" && /\bthe prince\b/i.test(spec.cast);
}

export function scopeLocalCharacters(
  spec: SceneVisualSpec,
  bible: StoryCharacter[],
): SceneVisualSpec {
  return {
    ...spec,
    visibleCharacterIds: bible
      .filter((character) => localCharacterVisible(character.id, spec))
      .map((character) => character.id),
  };
}
