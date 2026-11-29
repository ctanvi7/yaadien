import { expect, it } from "vitest";
import { createNarrationCaption, revealNarrationCaption } from "@/lib/narration-captions";

it.each([
  ["दादी ने कहानी सुनाई।", "दादी", "कहानी"],
  ["ಅಜ್ಜಿ ಕಥೆ ಹೇಳಿದಳು.", "ಅಜ್ಜಿ", "ಹೇಳಿದಳು"],
  ["Grandma told a story.", "Grandma", "a"],
  ["दादी told ಒಂದು ಕಥೆ.", "दादी", "ಒಂದು"],
])("reveals and rewinds words in %s", (text, first, later) => {
  const caption = createNarrationCaption(text, 10, 18, [], true);
  expect(revealNarrationCaption(caption, 10).current).toBe(first);
  expect(
    revealNarrationCaption(caption, 16).before + revealNarrationCaption(caption, 16).current,
  ).toContain(later);
  expect(revealNarrationCaption(caption, 10).current).toBe(first);
  expect(revealNarrationCaption(caption, 18)).toEqual({ before: text, current: "", after: "" });
});

it("uses matching segment windows and estimates timing after a transcript correction", () => {
  const segments = [
    {
      startSec: 12,
      endSec: 16,
      text: "Grandma smiled.",
      originalText: "दादी मुस्कुराईं।",
    },
  ];
  const original = createNarrationCaption("दादी मुस्कुराईं।", 10, 18, segments, true);
  const translation = createNarrationCaption("Grandma smiled.", 10, 18, segments, false);
  const corrected = createNarrationCaption("दादी हँसीं।", 10, 18, segments, true);
  expect(original.times).toEqual([12, 14]);
  expect(translation.times).toEqual([12, 14]);
  expect(corrected.times).toEqual([10, 14]);
});

it("keeps the active chunk short while leaving the full caption accessible at the end", () => {
  const text = Array.from({ length: 24 }, (_, i) => `word${i}`).join(" ");
  const caption = createNarrationCaption(text, 0, 24, [], true);
  expect(revealNarrationCaption(caption, 13)).toMatchObject({
    before: "word12 ",
    current: "word13",
  });
  expect(revealNarrationCaption(caption, 24).before).toBe(text);
});
