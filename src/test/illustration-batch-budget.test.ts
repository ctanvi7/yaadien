import { afterEach, expect, it, vi } from "vitest";
import type { SceneImageResult } from "@/lib/gemini-types";
import type { PersistedSceneRecord } from "@/lib/media-db";
import {
  getStoryPreparation,
  illustrateStorybook,
  openApprovedStorybook,
} from "@/lib/storybook-pipeline";

const painted = { ok: true, mimeType: "image/png", imageBase64: "YQ==" } as const;
afterEach(() => vi.useRealTimers());

async function fixture() {
  const audioBlob = new Blob(["original voice"], { type: "audio/webm" });
  const story = await openApprovedStorybook(
    {
      audioBlob,
      mimeType: audioBlob.type,
      durationSec: 24,
      detectedLanguage: "English",
      approvedTranscript: Array(4).fill("Grandmother pours tea.").join("\n"),
    },
    "memory-budget",
    { save: async () => {}, open: async () => {} },
  );
  let saved = { ...story, scenes: story.scenes.map((scene) => ({ ...scene })) };
  return {
    story,
    read: () => ({ ...saved, scenes: saved.scenes.map((scene) => ({ ...scene })) }),
    saveScene: async (id: string, patch: Partial<PersistedSceneRecord>) => {
      saved = {
        ...saved,
        scenes: saved.scenes.map((scene) => (scene.id === id ? { ...scene, ...patch } : scene)),
      };
    },
  };
}

it.each([0, 45_000])(
  "persists all four sequential images with %i ms per request",
  async (duration) => {
    vi.useFakeTimers();
    const db = await fixture();
    const generate = vi.fn(
      () =>
        new Promise<SceneImageResult>((resolve) => setTimeout(() => resolve(painted), duration)),
    );
    const batch = illustrateStorybook(db.story, generate, db.saveScene);
    await illustrateStorybook(db.story, generate, db.saveScene); // overlapping setup/navigation
    await vi.runAllTimersAsync();
    await batch;
    expect(generate.mock.calls).toHaveLength(4);
    const reopened = db.read();
    expect(getStoryPreparation(reopened, false)).toEqual({ state: "complete", ready: 4 });
    expect(reopened.audioBlob).toBe(db.story.audioBlob);
    expect(reopened.scenes.map(({ imageBlob }) => imageBlob?.size)).toEqual([1, 1, 1, 1]);
    if (duration)
      expect(reopened.scenes[3]?.imageAttempt).toMatchObject({ batchElapsedMs: 180_000 });
    await illustrateStorybook(reopened, generate, db.saveScene);
    expect(generate).toHaveBeenCalledTimes(4);
  },
);

it("saves partial pages and marks the unsent page after quota exhaustion", async () => {
  const db = await fixture();
  const generate = vi
    .fn<() => Promise<SceneImageResult>>()
    .mockResolvedValueOnce(painted)
    .mockResolvedValueOnce(painted)
    .mockResolvedValue({ ok: false, code: "IMAGE_QUOTA_EXHAUSTED", message: "Quota exhausted" });
  await illustrateStorybook(db.story, generate, db.saveScene);
  const reopened = db.read();
  expect(getStoryPreparation(reopened, false)).toEqual({ state: "partial", ready: 2 });
  expect(reopened.scenes.map(({ imageStatus }) => imageStatus)).toEqual([
    "ready",
    "ready",
    "failed",
    "failed",
  ]);
  expect(reopened.scenes[2]?.imageAttempt).toMatchObject({
    outcome: "IMAGE_QUOTA_EXHAUSTED",
    requestDispatched: true,
  });
  expect(reopened.scenes[3]?.imageAttempt).toMatchObject({
    outcome: "IMAGE_QUOTA_EXHAUSTED",
    requestDispatched: false,
  });
  await illustrateStorybook(reopened, generate, db.saveScene);
  expect(generate).toHaveBeenCalledTimes(3);
});

it("bounds an unanswered request and never repeats it or starts another page", async () => {
  vi.useFakeTimers();
  const db = await fixture();
  const generate = vi.fn(() => new Promise<SceneImageResult>(() => {}));
  const batch = illustrateStorybook(db.story, generate, db.saveScene);
  await vi.advanceTimersByTimeAsync(90_000);
  await batch;
  const reopened = db.read();
  expect(reopened.scenes.map(({ imageStatus }) => imageStatus)).toEqual(Array(4).fill("failed"));
  expect(reopened.scenes[0]?.imageAttempt).toMatchObject({
    outcome: "CLIENT_IMAGE_TIMEOUT",
    requestDispatched: true,
    elapsedMs: 90_000,
  });
  expect(reopened.scenes[1]?.imageAttempt).toMatchObject({ requestDispatched: false });
  await illustrateStorybook(reopened, generate, db.saveScene);
  expect(generate).toHaveBeenCalledTimes(1);
});

it("distinguishes overall time exhaustion from a missing scene prompt", async () => {
  vi.useFakeTimers();
  const db = await fixture();
  db.story.scenes[3]!.imagePrompt = "";
  const generate = vi.fn(async () => {
    vi.setSystemTime(Date.now() + 360_000);
    return painted;
  });
  await illustrateStorybook(db.story, generate, db.saveScene);
  expect(db.read().scenes.map(({ imageAttempt }) => imageAttempt?.outcome)).toEqual([
    "READY",
    "BATCH_BUDGET_EXHAUSTED",
    "BATCH_BUDGET_EXHAUSTED",
    "NO_SCENE_PROMPT",
  ]);
  expect(generate).toHaveBeenCalledTimes(1);
});
