import type { SceneVisualSpec } from "./gemini-types";

// This deliberately small vocabulary recognizes visible evidence, not story titles.
// Unknown actions or incompatible combinations remain placeholders.
export function localVisualSpec(beat: string): SceneVisualSpec | undefined {
  if (/\b(?:never|not|instead of)\b|नहीं|ಇಲ್ಲ/iu.test(beat)) return undefined;
  const has = (pattern: RegExp) => pattern.test(beat);
  const rapunzel = has(/\bRapunzel\b|रैपुंज[़]?ेल|रापुंज[़]?ेल|रॅपुंजेल|रॅपन्ज[़]?ेल|रॅपंज[़]?ेल/iu);
  const prince = has(/\bprince\b|राजकुमार|ರಾಜಕುಮಾರ/iu);
  const cinderella = has(/\bCinderella\b|सिंड्रेला|ಸಿಂಡ್ರೆಲಾ/iu);
  const hair = has(/\bhair\b|बाल|ಕೂದಲು/iu);
  const golden = has(/\bgolden\b|सुनहर|ಚಿನ್ನದ/iu);
  const long = has(/\blong\b|लंब|लम्ब|ಉದ್ದ/iu);
  const tower = has(/\btower\b|मीनार|टावर|ಗೋಪುರ/iu);
  const window = has(/\bwindow\b|खिड़की|खिडकी|ಕಿಟಕಿ/iu);
  const meadow = has(/\bmeadow\b|घास के मैदान|ಹುಲ್ಲುಗಾವಲು/iu);
  const hairDescription = [long && "long", golden && "golden", "hair"].filter(Boolean).join(" ");
  const towerDescription = [has(/\btall\b|ऊँची|ऊंची|ಎತ್ತರ/iu) && "tall", has(/\bstone\b|पत्थर|ಕಲ್ಲು/iu) && "stone", "tower"].filter(Boolean).join(" ");
  const make = (cast: string, action: string, objects: string[], setting: string): SceneVisualSpec => ({
    cast, action, objects, setting, atmosphere: "", continuity: "", framing: "Medium shot",
    sourceQuote: beat.slice(0, 400),
  });
  if (rapunzel && hair && tower && prince && has(/\bclimb\w*\b|चढ़|ಏರ/iu)) {
    return make("Rapunzel and the prince", `The prince climbs the ${hairDescription} at the ${towerDescription}`, [hairDescription], towerDescription);
  }
  if (rapunzel && hair && tower && has(/\blower\w*\b|लटका|नीचे छोड़|ಇಳಿಸ/iu)) {
    const below = prince && has(/\bbelow\b|नीचे|ಕೆಳಗೆ/iu);
    const sings = has(/\bsing\w*\b|गाती|गाते|गाना|गा रही|गीत|ಹಾಡು/iu);
    const listening = below && sings && has(/\bhear\w*\b|सुन|ಕೇಳು/iu);
    const opening = listening ? "The prince listens below the tower as " :
      below ? "The prince is below the tower as " : "";
    return make(below ? "Rapunzel and the prince" : "Rapunzel",
      `${opening}Rapunzel lowers her ${hairDescription}${sings ? " while singing" : ""}`,
      [hairDescription], towerDescription);
  }
  if (rapunzel && hair && meadow && has(/\brun\w*\b|दौड़|ಓಡು/iu)) {
    return make("Rapunzel", `Rapunzel runs through the meadow with her ${hairDescription}${has(/\bwind\b|हवा|ಗಾಳಿ/iu) ? " flowing in the wind" : ""}`, [hairDescription], "Meadow");
  }
  if (rapunzel && hair && tower && window && has(/\balone\b|अकेली|ಒಬ್ಬಳೇ/iu)) {
    return make("Rapunzel alone", `Rapunzel appears alone at the ${towerDescription} window with her ${hairDescription} clearly visible`, [hairDescription, "window"], towerDescription);
  }
  if (cinderella && prince && has(/\bglass slipper\b|काँच की जूती|कांच की जूती/iu) && has(/\b(?:puts on|wears)\b|पहन/iu)) {
    return make("Cinderella and the prince", "Cinderella wears the glass slipper", ["glass slipper"], "");
  }
  if (has(/\b(?:grandmother|ajji)\b|दादी|ಅಜ್ಜಿ/iu) && has(/\btea\b|चाय|ಚಹಾ/iu) && has(/\bpour\w*\b|उँडेल|डाल|ಸುರಿ/iu)) {
    const veranda = has(/\bveranda\b|बरामद|ಜಗುಲಿ/iu);
    const sari = has(/\bsari\b|साड़ी|ಸೀರೆ/iu);
    return make(sari ? "Grandmother in a sari" : "Grandmother", "Grandmother pours tea", ["tea"], veranda ? "Veranda" : "");
  }
  return undefined;
}
