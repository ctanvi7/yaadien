import { afterEach, describe, expect, it, vi } from "vitest";
import {
  getTranscriptForReview,
  illustrateStorybook,
  openApprovedStorybook,
  WATERCOLOR_PLACEHOLDERS,
} from "@/lib/storybook-pipeline";
import type { PersistedDraftRecord, PersistedSceneRecord } from "@/lib/media-db";

const draft: Omit<PersistedDraftRecord, "id"> = {
  audioBlob: new Blob(["original voice"], { type: "audio/webm" }),
  mimeType: "audio/webm",
  durationSec: 24,
  source: "recording",
  detectedLanguage: "English",
  recordedAt: "2026-11-29T00:00:00.000Z",
  verbatimTranscript: "We visited grandma, made tea, heard rain, and walked home.",
};
afterEach(() => vi.useRealTimers());

describe("deadline-safe storybook", () => {
  it("offers manual review after a transcription timeout or provider failure", async () => {
    vi.useFakeTimers();
    const request = getTranscriptForReview(new Promise<never>(() => {}));
    await vi.advanceTimersByTimeAsync(12_000);
    await expect(request).resolves.toMatchObject({ mode: "manual" });
    await expect(
      getTranscriptForReview(Promise.resolve({ ok: false, message: "Provider unavailable" })),
    ).resolves.toMatchObject({ mode: "manual", message: "Provider unavailable" });
  });

  it("saves and opens a four-page story even if planning hangs and images fail", async () => {
    vi.useFakeTimers();
    const events: string[] = [];
    const save = vi.fn(async () => {
      events.push("save");
    });
    const open = vi.fn(async () => {
      events.push("open");
    });
    const paint = vi.fn(async () => ({
      ok: false as const,
      code: "IMAGE_QUOTA_EXHAUSTED" as const,
      message: "Quota unavailable",
    }));
    const saveScene = vi.fn(async () => {});
    const pipeline = openApprovedStorybook(draft, "memory-test", {
      plan: () => new Promise<never>(() => {}),
      save,
      open,
      onPlanning: (report) => expect(report).toMatchObject({
        outcome: "fallback", category: "client-deadline", localVisualPages: 0,
      }),
      illustrate: (story) => {
        events.push("illustrate");
        void illustrateStorybook(story, paint, saveScene);
      },
    });
    await vi.advanceTimersByTimeAsync(5000);
    const story = await pipeline;
    expect(events).toEqual(["save", "open", "illustrate"]);
    expect(story.audioBlob).toBe(draft.audioBlob);
    expect(story.scenes.map((scene) => scene.placeholderImage)).toEqual(WATERCOLOR_PLACEHOLDERS);
    expect(story.scenes.map((scene) => scene.startSec)).toEqual([0, 6, 12, 18]);
    expect(story.scenes.every((scene) => scene.caption)).toBe(true);
    expect(paint).not.toHaveBeenCalled();
    expect(saveScene).not.toHaveBeenCalled();
  });

  it("upgrades placeholders in order when images arrive and skips completed scenes", async () => {
    const story = await openApprovedStorybook({
      ...draft,
      approvedTranscript: Array(4).fill("Grandmother pours tea on the veranda.").join("\n"),
    }, "memory-upgrades", {
      save: async () => {},
      open: async () => {},
    });
    story.scenes[0]!.imageStatus = "ready";
    const generate = vi.fn(async () => ({
      ok: true as const,
      mimeType: "image/png",
      imageBase64: "YQ==",
    }));
    await illustrateStorybook(story, generate, async (id, patch: Partial<PersistedSceneRecord>) => {
      Object.assign(
        story.scenes.find((scene) => scene.id === id)!,
        patch,
      );
    });
    expect(generate.mock.calls).toHaveLength(3);
    expect(
      story.scenes
        .slice(1)
        .every((scene) => scene.imageStatus === "ready" && scene.imageBlob?.size === 1),
    ).toBe(true);
    expect(story.audioBlob).toBe(draft.audioBlob);
  });
});
