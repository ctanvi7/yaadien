export const AUTO_LANGUAGE = "Auto Detect";
const languageNames = new Map([
  ["en", "English"],
  ["english", "English"],
  ["hi", "Hindi"],
  ["hindi", "Hindi"],
  ["kn", "Kannada"],
  ["kannada", "Kannada"],
  ["ta", "Tamil"],
  ["tamil", "Tamil"],
  ["te", "Telugu"],
  ["telugu", "Telugu"],
]);

export function normalizeLanguage(value: string) {
  const label = value
    .trim()
    .toLowerCase()
    .replace(/[-_][a-z]{2}$/i, "");
  if (/^(mixed( languages)?|multilingual|code[- ]?switching)$/.test(label))
    return "Mixed languages";
  return languageNames.get(label) ?? "Original speech";
}

// Script is useful evidence when a provider label or recording hint disagrees
// with the actual transcript. Latin script alone cannot identify a language.
export function storyLanguage(text: string, detected: string) {
  const scripts = [
    ["Hindi", /\p{Script=Devanagari}/u],
    ["Kannada", /\p{Script=Kannada}/u],
    ["Tamil", /\p{Script=Tamil}/u],
    ["Telugu", /\p{Script=Telugu}/u],
  ] as const;
  const matches = scripts.filter(([, pattern]) => pattern.test(text));
  if (
    matches.length > 1 ||
    normalizeLanguage(detected) === "Mixed languages" ||
    (matches.length && (text.match(/\b[A-Za-z]{2,}\b/g)?.length ?? 0) >= 3)
  ) {
    return "Mixed languages";
  }
  if (matches.length) return matches[0]![0];
  return text.trim() ? normalizeLanguage(detected) : "Original speech";
}

export function fallbackStoryTitle(text: string, language: string) {
  const characters = [
    [/\bRapunzel\b|र[ैॅा]प(?:ुं|ं|न्|ुन)?ज[़]?ेल|ರಾಪುಂಜೆಲ್/iu, "Rapunzel"],
    [/\bCinderella\b|सिंड्रेला|ಸಿಂಡ್ರೆಲಾ/iu, "Cinderella"],
  ] as const;
  const named = characters.filter(([pattern]) => pattern.test(text));
  return named.length === 1
    ? named[0]![1]
    : language === "Hindi"
      ? "मेरी याद"
      : language === "Kannada"
        ? "ನನ್ನ ನೆನಪು"
        : "My Story";
}
