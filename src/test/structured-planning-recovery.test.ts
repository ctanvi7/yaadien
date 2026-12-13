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
    expect(story.characterBible).toContainEqual({
      id: "rapunzel",
      description: "Rapunzel",
      hair: "long golden hair",
    });
    expect(story.artBible?.paperTexture).toBe("warm cold-pressed grain");
    expect(story.scenes[0]?.visualSpec?.visibleCharacterIds).toEqual(["rapunzel"]);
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

it("keeps split Hindi evidence together across four ordered fallback pages", async () => {
  const transcript = [
    "रॅपन्ज़ेल ऊँचे पत्थर के टावर की खिड़की पर बैठी थी।उसके लंबे सुनहरे बाल दिख रहे थे।",
    rapunzel[1],
    rapunzel[2],
    "रॅपन्ज़ेल खुले मैदान में दौड़ी।उसके लंबे सुनहरे बाल हवा में लहरा रहे थे।",
  ].join("");
  const audioBlob = new Blob(["original voice"], { type: "audio/webm" });
  const story = await openApprovedStorybook(
    {
      audioBlob,
      mimeType: audioBlob.type,
      durationSec: 20,
      detectedLanguage: "Hindi",
      approvedTranscript: transcript,
    },
    "memory-split-facts",
    { save: async () => {}, open: async () => {} },
  );
  expect(story.scenes.map(({ visualSpec }) => visualSpec?.action)).toEqual([
    expect.stringMatching(/tall stone tower window.*long golden hair/),
    expect.stringMatching(/prince.*lowers her long golden hair/),
    expect.stringMatching(/prince climbs the long golden hair/),
    expect.stringMatching(/runs through the field.*long golden hair.*wind/),
  ]);
  expect(
    story.scenes
      .map(({ originalCaption }) => originalCaption)
      .join("")
      .replace(/\s/g, ""),
  ).toBe(transcript.replace(/\s/g, ""));
});

const planningInput = {
  approvedTranscript: rapunzel.join(" "),
  verbatimTranscript: rapunzel.join(" "),
  durationSec: 20,
  detectedLanguage: "Hindi",
  summary: "",
  facts: [],
  segments: [],
  storyteller: "Family Elder",
};
const planningConfig = readGeminiConfig({
  GEMINI_API_KEY: "private-test-key",
  GEMINI_TEXT_TIMEOUT_MS: "3500",
});

it("uses the compatible planner only after a 2.5 Flash 404 and stops if unavailable", async () => {
  const fetcher = vi
    .fn<typeof fetch>()
    .mockImplementation(async () => Response.json({}, { status: 404 }));
  const result = await runGenerateStoryScenes(planningInput, planningConfig, fetcher);
  expect(fetcher.mock.calls.map(([url]) => String(url).split("/models/")[1])).toEqual([
    "gemini-2.5-flash:generateContent",
    "gemini-3.1-flash-lite:generateContent",
  ]);
  expect(result).toMatchObject({ ok: false, planningFailure: "provider-error" });
});

it("classifies the actual provider abort without resending the request or exposing story data", async () => {
  vi.useFakeTimers();
  vi.stubEnv("ILLUSTRATION_DEBUG", "true");
  try {
    const fetcher = vi.fn<typeof fetch>().mockImplementation(
      (_, init) =>
        new Promise((_, reject) => {
          init?.signal?.addEventListener("abort", () => reject(new Error("request aborted")), {
            once: true,
          });
        }),
    );
    const request = runGenerateStoryScenes(planningInput, planningConfig, fetcher);
    await vi.advanceTimersByTimeAsync(3_500);
    const result = await request;
    expect(result).toMatchObject({
      ok: false,
      planningFailure: "provider-timeout",
      planningRequest: {
        model: planningConfig.textModel,
        configuredTimeoutMs: 3500,
        durationMs: 3500,
        attempts: 1,
        retried: false,
        outcome: "timeout",
        httpStatus: null,
      },
    });
    expect(JSON.stringify(result)).not.toContain(planningInput.approvedTranscript);
    expect(JSON.stringify(result)).not.toContain("private-test-key");
    expect(fetcher).toHaveBeenCalledTimes(1);
  } finally {
    vi.unstubAllEnvs();
    vi.useRealTimers();
  }
});

it("honors retry-after once for a temporary rejection within the same budget", async () => {
  vi.useFakeTimers();
  vi.stubEnv("ILLUSTRATION_DEBUG", "true");
  try {
    const fetcher = vi.fn<typeof fetch>().mockImplementation(async () =>
      Response.json(
        { error: { status: "RESOURCE_EXHAUSTED" } },
        {
          status: 429,
          headers: { "retry-after": "1" },
        },
      ),
    );
    const request = runGenerateStoryScenes(planningInput, planningConfig, fetcher);
    await vi.advanceTimersByTimeAsync(1_000);
    await expect(request).resolves.toMatchObject({
      ok: false,
      planningRequest: { attempts: 2, retried: true, outcome: "http-error", httpStatus: 429 },
    });
    expect(fetcher).toHaveBeenCalledTimes(2);
  } finally {
    vi.unstubAllEnvs();
    vi.useRealTimers();
  }
});

it.each([
  { status: 429, message: "Quota exceeded, limit: 0", category: "provider-quota" },
  { status: 503, message: "Upstream unavailable", category: "provider-error", retryAfter: "30" },
  { status: 429, message: "Limit may recover", category: "provider-error", retryAfter: "30" },
])(
  "does not retry exhausted, uncertain, or out-of-budget responses ($status $message)",
  async ({ status, message, category, retryAfter }) => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
      Response.json(
        { error: { message } },
        {
          status,
          headers: { "retry-after": retryAfter ?? "1" },
        },
      ),
    );
    const result = await runGenerateStoryScenes(planningInput, planningConfig, fetcher);
    expect(result).toMatchObject({ ok: false, planningFailure: category });
    expect(result.planningRequest).toBeUndefined();
    expect(fetcher).toHaveBeenCalledTimes(1);
  },
);
