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
    /mixed|code.?switch/i.test(detected) ||
    (matches.length && (text.match(/\b[A-Za-z]{2,}\b/g)?.length ?? 0) >= 3)
  ) {
    return "Mixed languages";
  }
  if (matches.length) return matches[0]![0];
  return /^(English|Hindi|Kannada|Tamil|Telugu)$/i.test(detected.trim()) && text.trim()
    ? detected.trim()
    : "Original speech";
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
