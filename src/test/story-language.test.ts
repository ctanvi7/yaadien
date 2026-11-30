import { expect, it } from "vitest";
import { fallbackStoryTitle, storyLanguage } from "@/lib/story-language";
import { openApprovedStorybook, PERSONAL_PLACEHOLDER } from "@/lib/storybook-pipeline";
import { INITIAL_STORIES } from "@/lib/story-data";

it.each([
  ["दादी ने कहानी सुनाई।", "English", "Hindi"],
  ["ಅಜ್ಜಿ ಕಥೆ ಹೇಳಿದರು.", "Hindi", "Kannada"],
  ["Grandmother told a story.", "English", "English"],
  ["दादी ने कहा let's go outside.", "English", "Mixed languages"],
  ["Grandmother told a story.", "Auto Detect", "Original speech"],
])("labels %s using transcript evidence", (text, reported, expected) => {
  expect(storyLanguage(text, reported)).toBe(expected);
});

it("uses a named or neutral title and a neutral placeholder for personal pages only", async () => {
  expect(fallbackStoryTitle("बहुत समय पहले रैपुंजेल ने देखा।", "Hindi")).toBe("Rapunzel");
  expect(fallbackStoryTitle("बहुत समय पहले हमने खाना बनाया।", "Hindi")).toBe("मेरी याद");
  expect(fallbackStoryTitle("Once upon a time we made dinner.", "English")).toBe("My Story");
  const story = await openApprovedStorybook(
    {
      audioBlob: new Blob(["voice"]),
      mimeType: "audio/webm",
      durationSec: 8,
      detectedLanguage: "English",
      approvedTranscript: "बहुत समय पहले हमने खाना बनाया।",
    },
    "memory-title",
    { save: async () => {}, open: async () => {} },
  );
  expect(story.title).toBe("मेरी याद");
  expect(story.scenes.map((scene) => scene.placeholderImage)).toEqual(
    Array(4).fill(PERSONAL_PLACEHOLDER),
  );
  for (const id of ["paper-boats", "deepavali-magic"]) {
    const sample = INITIAL_STORIES.find((item) => item.id === id)!;
    expect(
      sample.scenes.every((scene) => scene.image && scene.image !== PERSONAL_PLACEHOLDER),
    ).toBe(true);
  }
});
