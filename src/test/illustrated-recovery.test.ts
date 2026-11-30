// @vitest-environment node
import { expect, it, vi } from "vitest";
import {
  readGeminiConfig,
  runGenerateSceneImage,
  runGenerateStoryScenes,
  runTranscribeMemory,
} from "@/lib/gemini.server";
import type { SceneImageResult } from "@/lib/gemini-types";
import type { PersistedPersonalStory, PersistedSceneRecord } from "@/lib/media-db";
import {
  finishApprovedStorybook,
  getStoryPreparation,
  illustrateStorybook,
  openApprovedStorybook,
} from "@/lib/storybook-pipeline";

const approved = [
  "Cinderella arrives at the palace.",
  "Cinderella dances with the prince in the ballroom.",
  "Cinderella drops her glass slipper at the palace.",
  "Cinderella wears the glass slipper beside the prince.",
].join(" ");
const bytes = Uint8Array.from([0x1a, 0x45, 0xdf, 0xa3, 5, 6]);
const original = new Blob([bytes], { type: "audio/webm" });
const approvedDraft = {
  approvedTranscript: approved,
  audioBlob: original,
  mimeType: original.type,
  durationSec: 59,
  detectedLanguage: "English",
};
const config = readGeminiConfig({
  GEMINI_API_KEY: "test-key",
  GEMINI_MODEL: "gemini-3.6-flash",
  IMAGE_PROVIDER: "cloudflare",
  CLOUDFLARE_ACCOUNT_ID: "a".repeat(32),
  CLOUDFLARE_API_TOKEN: "test-token",
});

async function memory() {
  let saved: PersistedPersonalStory | null = null;
  await openApprovedStorybook(approvedDraft, "memory-outage", {
    planInBackground: true,
    open: async () => {},
    save: async (story) => {
      saved = story;
    },
  });
  const read = () => saved!;
  return {
    read,
    claim: async () => (saved = { ...read(), planning: "started" }),
    complete: async (
      _id: string,
      update: (draft: PersistedPersonalStory) => PersistedPersonalStory,
      failed: boolean,
    ) => (saved = { ...update(read()), planning: failed ? "failed" : "finished" }),
    saveScene: async (id: string, patch: Partial<PersistedSceneRecord>) => {
      saved = {
        ...read(),
        scenes: read().scenes.map((page) => (page.id === id ? { ...page, ...patch } : page)),
      };
    },
  };
}

it("transcribes, survives repeated explicit planning 503, then paints and saves four English fallback scenes", async () => {
  vi.useFakeTimers();
  try {
    const speech = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ supportedGenerationMethods: ["generateContent"] }))
      .mockResolvedValueOnce(
        Response.json({ candidates: [{ content: { parts: [{ text: approved }] } }] }),
      );
    const transcribed = await runTranscribeMemory(
      {
        audioBase64: Buffer.from(bytes).toString("base64"),
        mimeType: original.type,
        durationSec: 59,
        languageHint: "English",
      },
      config,
      speech,
    );
    expect(transcribed).toMatchObject({ ok: true, data: { verbatimTranscript: approved } });
    const db = await memory();
    const planner = vi
      .fn<typeof fetch>()
      .mockImplementation(async () =>
        Response.json(
          { error: { status: "UNAVAILABLE" } },
          { status: 503, headers: { "retry-after": "1" } },
        ),
      );
    const pending = finishApprovedStorybook(db.read().id, {
      ...db,
      plan: () =>
        runGenerateStoryScenes(
          {
            approvedTranscript: approved,
            verbatimTranscript: approved,
            summary: "",
            facts: [],
            segments: [],
            durationSec: 59,
            detectedLanguage: "English",
            storyteller: "Family Elder",
          },
          config,
          planner,
        ),
    });
    await vi.advanceTimersByTimeAsync(1_000);
    const fallback = (await pending)!;
    expect(planner).toHaveBeenCalledTimes(2);
    expect(fallback.planning).toBe("failed");
    expect(fallback.scenes.every((page) => page.visualSpec?.action && page.imagePrompt)).toBe(true);
    const painter = vi
      .fn<typeof fetch>()
      .mockImplementation(async () =>
        Response.json({ success: true, result: { image: "/9j/AQIDBAUGBwgJ" } }),
      );
    await illustrateStorybook(
      fallback,
      (page, sceneIndex) =>
        runGenerateSceneImage(
          {
            storyId: fallback.id,
            storyTitle: fallback.title,
            visualGuide: fallback.visualGuide,
            scenePrompt: page.imagePrompt,
            sceneIndex,
            visualSpec: page.visualSpec,
            groundedVisuals: fallback.groundedVisuals,
          },
          config,
          painter,
        ),
      db.saveScene,
    );
    expect(painter).toHaveBeenCalledTimes(4);
    const prompts = painter.mock.calls.map(([, init]) => JSON.parse(String(init?.body)).prompt);
    expect(prompts[0]).toMatch(/Cinderella arrives at the palace/);
    expect(prompts[2]).toMatch(/glass slipper/);
    const reopened = db.read();
    expect(getStoryPreparation(reopened, false)).toEqual({ state: "complete", ready: 4 });
    expect(reopened.audioBlob).toBe(original);
    expect(reopened.approvedTranscript).toBe(approved);
    expect(reopened.artBible).toBeDefined();
    expect(reopened.characterBible).toBeDefined();
  } finally {
    vi.useRealTimers();
  }
});

it("isolates invalid base64 and never reports a failed image write as ready", async () => {
  const db = await memory();
  const image = { ok: true, mimeType: "image/jpeg", imageBase64: "/9j/AQIDBAUGBwgJ" } as const;
  const generate = vi
    .fn<() => Promise<SceneImageResult>>()
    .mockResolvedValueOnce({ ...image, imageBase64: "%" })
    .mockResolvedValue(image);
  await illustrateStorybook(db.read(), generate, async (id, patch) => {
    if (id === "scene-3" && patch.imageStatus === "ready") throw new Error("Storage write failed");
    await db.saveScene(id, patch);
  });
  expect(db.read().scenes.map((page) => page.imageStatus)).toEqual([
    "failed",
    "ready",
    "failed",
    "failed",
  ]);
  expect(db.read().scenes[0]?.imageAttempt?.outcome).toBe("IMAGE_DECODE_FAILED");
  expect(db.read().scenes[2]?.imageAttempt?.outcome).toBe("IMAGE_SAVE_FAILED");
  expect(getStoryPreparation(db.read(), false)).toEqual({ state: "partial", ready: 1 });
});
