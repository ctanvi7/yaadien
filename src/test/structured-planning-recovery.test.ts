import { describe, expect, it, vi } from "vitest";
import { readGeminiConfig, runGenerateStoryScenes } from "@/lib/gemini.server";
import { localVisualSpec } from "@/lib/local-visual-plan";
import { openApprovedStorybook } from "@/lib/storybook-pipeline";

const rapunzel = [
  "रैपुंजेल ऊँची पत्थर की मीनार की खिड़की पर अकेली थी और उसके बहुत लंबे सुनहरे बाल साफ़ दिख रहे थे।",
  "राजकुमार मीनार के नीचे खड़ा था और रैपुंजेल को गाते सुन रहा था जब उसने अपने लंबे सुनहरे बाल लटका दिए।",
  "राजकुमार मीनार पर रैपुंजेल के लंबे सुनहरे बालों से चढ़ गया, फिर दोनों ने लालटेन देखीं।",
  "रैपुंजेल घास के मैदान में आज़ादी से दौड़ी और उसके लंबे सुनहरे बाल हवा में लहराए।",
];

describe("structured planning recovery", () => {
  it("opens all four Hindi Rapunzel pages with grounded English prompts after planning fails", async () => {
    const audioBlob = new Blob(["original voice"], { type: "audio/webm" });
    const story = await openApprovedStorybook(
      {
        audioBlob,
        mimeType: audioBlob.type,
        durationSec: 20,
        detectedLanguage: "Hindi",
        approvedTranscript: rapunzel.join("\n"),
      },
      "rapunzel-recovery",
      { save: async () => {}, open: async () => {} },
    );
    expect(story.audioBlob).toBe(audioBlob);
    expect(story.scenes.map((page) => page.originalCaption)).toEqual(rapunzel);
    const [first, second, third, fourth] = story.scenes;
    expect(first?.imagePrompt).toMatch(/alone.*tall stone tower window.*long golden hair/);
    expect(second?.imagePrompt).toMatch(/prince.*lowers her long golden hair.*singing/);
    expect(third?.imagePrompt).toMatch(/prince climbs the long golden hair/);
    expect(third?.originalCaption).toContain("लालटेन");
    expect(fourth?.imagePrompt).toMatch(/runs through the meadow.*long golden hair.*wind/);
    expect(
      story.scenes.every((page) => page.visualSpec && !/[\u0900-\u097f]/u.test(page.imagePrompt)),
    ).toBe(true);
  });

  it("keeps Kannada and English evidence without inferring geography or clothing", () => {
    expect(localVisualSpec("ಅಜ್ಜಿ ಚಹಾ ಸುರಿಸಿದರು.")).toMatchObject({
      action: "Grandmother pours tea",
      setting: "",
      objects: ["tea"],
    });
    expect(localVisualSpec("Cinderella wears the glass slipper beside the prince.")).toMatchObject({
      cast: "Cinderella and the prince",
      setting: "",
      objects: ["glass slipper"],
    });
    expect(localVisualSpec("ನಾವು ಮನೆಗೆ ಹೋದೆವು.")).toBeUndefined();
  });

  it.each([
    ["{invalid", 200, "malformed-json"],
    ["{}", 200, "payload-shape"],
    ["incompatible", 400, "request-rejected"],
  ] as const)(
    "classifies an unusable planning response (%s)",
    async (text, status, planningFailure) => {
      const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(
        Response.json(
          {
            candidates: [{ content: { parts: [{ text }] } }],
          },
          { status },
        ),
      );
      const transcript = rapunzel.join("\n");
      await expect(
        runGenerateStoryScenes(
          {
            approvedTranscript: transcript,
            verbatimTranscript: transcript,
            durationSec: 20,
            detectedLanguage: "Hindi",
            summary: "",
            facts: [],
            segments: [],
            storyteller: "Family Elder",
          },
          readGeminiConfig({ GEMINI_API_KEY: "test-key" }),
          fetcher,
        ),
      ).resolves.toMatchObject({
        ok: false,
        planningFailure,
      });
      expect(fetcher).toHaveBeenCalledTimes(1);
    },
  );
  it("allows a Gemini planning response that takes longer than the old deadline", async () => {
    vi.useFakeTimers();
    try {
      const fetcher = vi.fn<typeof fetch>().mockImplementation(
        () =>
          new Promise((resolve) =>
            setTimeout(
              () =>
                resolve(
                  Response.json({
                    candidates: [{ content: { parts: [{ text: "{}" }] } }],
                  }),
                ),
              7_000,
            ),
          ),
      );
      const request = runGenerateStoryScenes(
        {
          approvedTranscript: rapunzel.join("\n"),
          verbatimTranscript: rapunzel.join("\n"),
          durationSec: 20,
          detectedLanguage: "Hindi",
          summary: "",
          facts: [],
          segments: [],
          storyteller: "Family Elder",
        },
        readGeminiConfig({ GEMINI_API_KEY: "test-key", GEMINI_TEXT_TIMEOUT_MS: "10000" }),
        fetcher,
      );
      await vi.advanceTimersByTimeAsync(7_000);
      // This invalid fixture reached payload validation instead of timing out in the transport.
      await expect(request).resolves.toMatchObject({ ok: false, planningFailure: "payload-shape" });
    } finally {
      vi.useRealTimers();
    }
  });
});
