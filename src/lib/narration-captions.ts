import type { TranscriptSegment } from "./gemini-types";

const segmenter =
  typeof Intl.Segmenter === "function"
    ? new Intl.Segmenter(undefined, { granularity: "word" })
    : null;

function words(text: string) {
  if (!segmenter)
    return [...text.matchAll(/\S+/gu)].map((match) => ({
      value: match[0],
      start: match.index,
      end: match.index + match[0].length,
    }));
  return [...segmenter.segment(text)]
    .filter((part) => part.isWordLike)
    .map((part) => ({
      value: part.segment,
      start: part.index,
      end: part.index + part.segment.length,
    }));
}

export function createNarrationCaption(
  text: string,
  start: number,
  end: number,
  segments: TranscriptSegment[],
  original: boolean,
) {
  const tokens = words(text);
  const estimated = tokens.map((_, index) => start + ((end - start) * index) / tokens.length);
  // The provider exposes segment, not word, timestamps. Use their windows only
  // where the displayed caption matches an unambiguous contiguous sequence.
  const timed = segments.flatMap((segment) => {
    const part = words(original ? segment.originalText : segment.text);
    if (segment.startSec >= end || segment.endSec <= start || segment.endSec <= segment.startSec)
      return [];
    return part.map((word, index) => ({
      value: word.value,
      time: segment.startSec + ((segment.endSec - segment.startSec) * index) / part.length,
    }));
  });
  const matches = timed.flatMap((_, offset) =>
    tokens.length && tokens.every((word, index) => word.value === timed[offset + index]?.value)
      ? [offset]
      : [],
  );
  const match = matches.length === 1 ? matches[0] : undefined;
  const aligned = match === undefined ? [] : timed.slice(match, match + tokens.length);
  const times =
    aligned.length &&
    aligned.every(
      ({ time }, index) =>
        time >= start && time < end && (index === 0 || time >= aligned[index - 1]!.time),
    )
      ? aligned.map(({ time }) => time)
      : estimated;
  return { text, tokens, times, end };
}

export function revealNarrationCaption(
  caption: ReturnType<typeof createNarrationCaption>,
  time: number,
) {
  const { text, tokens, times, end } = caption;
  if (time >= end || !tokens.length) return { before: text, current: "", after: "" };
  const next = times.findIndex((position) => position > time);
  const index = (next === -1 ? times.length : next) - 1;
  if (index < 0) return { before: "", current: "", after: "" };
  const chunkStart = Math.floor(index / 12) * 12;
  const word = tokens[index]!;
  return {
    before: text.slice(chunkStart === 0 ? 0 : tokens[chunkStart]!.start, word.start),
    current: word.value,
    after: text.slice(word.end, tokens[index + 1]?.start ?? text.length),
  };
}
