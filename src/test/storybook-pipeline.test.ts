import { afterEach, describe, expect, it, vi } from "vitest";
import {
  finishApprovedStorybook,
  getTranscriptForReview,
  illustrateStorybook,
  openApprovedStorybook,
  WATERCOLOR_PLACEHOLDERS,
} from "@/lib/storybook-pipeline";
import type { ScenePlanResult } from "@/lib/gemini-types";
import type {
  PersistedDraftRecord,
  PersistedPersonalStory,
  PersistedSceneRecord,
} from "@/lib/media-db";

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

  async function savedStory() {
    let saved: PersistedPersonalStory | undefined;
    const open = vi.fn(async () => {});
    const initial = await openApprovedStorybook(draft, "memory-test", {
      planInBackground: true,
      save: async (story) => {
        saved = story;
      },
      open,
    });
    const read = () => ({ ...structuredClone(saved!), audioBlob: saved!.audioBlob });
    return {
      initial,
      open,
      read,
      edit: (update: (story: PersistedPersonalStory) => void) => update(saved!),
      claim: async () => {
        if (saved?.planning !== "pending") return null;
        saved = { ...saved, planning: "started" };
        return read();
      },
      complete: async (
        _id: string,
        update: (story: PersistedPersonalStory) => PersistedPersonalStory,
      ) => {
        if (saved?.planning !== "started") return null;
        saved = { ...update(saved), planning: "finished" };
        return saved;
      },
    };
  }

  it("opens immediately and upgrades a slow plan once while keeping a saved edit and captions", async () => {
    vi.useFakeTimers();
    const db = await savedStory();
    const { initial } = db;
    expect(db.open).toHaveBeenCalledWith(initial.id);
    expect(initial.scenes.map((page) => page.placeholderImage)).toEqual(WATERCOLOR_PLACEHOLDERS);
    const visualSpec = {
      cast: "Grandmother",
      action: "Grandmother pours tea",
      objects: ["tea"],
      setting: "",
      atmosphere: "",
      continuity: "",
    };
    const plan = vi.fn(
      () =>
        new Promise<ScenePlanResult>((resolve) =>
          setTimeout(
            () =>
              resolve({
                ok: true,
                data: {
                  title: "Other title",
                  era: initial.era,
                  tags: initial.tags,
                  visualGuide: "Grandmother",
                  scenes: initial.scenes.map((page) => ({
                    ...page,
                    originalCaption: "Provider caption",
                    startSec: 0,
                    imagePrompt: visualSpec.action,
                    visualSpec,
                  })),
                },
              }),
            10_000,
          ),
        ),
    );
    const upgrading = finishApprovedStorybook(initial.id, { ...db, plan });
    await vi.advanceTimersByTimeAsync(5_001);
    expect(db.read().scenes[0]!.imagePrompt).toBe("");
    // A second open or refresh observes the saved state and does not launch a second request.
    expect(db.read().planning).toBe("started");
    expect(await finishApprovedStorybook(initial.id, { ...db, plan })).toBeNull();
    db.edit((story) => {
      story.isFavorite = true;
      story.scenes[0]!.imageCorrection = "A saved manual correction";
    });
    await vi.advanceTimersByTimeAsync(5_000);
    expect((await upgrading)?.scenes[1]?.visualSpec).toEqual(visualSpec);
    expect(db.read()).toMatchObject({ planning: "finished", isFavorite: true });
    expect(db.read().scenes[0]?.imageCorrection).toBe("A saved manual correction");
    expect(
      db.read().scenes.map(({ originalCaption, startSec }) => [originalCaption, startSec]),
    ).toEqual(initial.scenes.map(({ originalCaption, startSec }) => [originalCaption, startSec]));
    expect(plan).toHaveBeenCalledTimes(1);
  });

  it.each(["provider-timeout", "provider-quota"] as const)(
    "keeps the saved fallback after %s",
    async (category) => {
      const db = await savedStory();
      const plan = vi.fn(async (): Promise<ScenePlanResult> => ({
        ok: false,
        code: "UPSTREAM_ERROR",
        message: "Unavailable",
        planningFailure: category,
      }));
      const onPlanning = vi.fn();
      await finishApprovedStorybook(db.initial.id, { ...db, plan, onPlanning });
      const reopened = db.read();
      expect(reopened.audioBlob.size).toBe(db.initial.audioBlob.size);
      expect(reopened.scenes).toEqual(db.initial.scenes);
      expect(onPlanning).toHaveBeenCalledWith({
        outcome: "fallback",
        category,
        localVisualPages: 0,
      });
      expect(await finishApprovedStorybook(reopened.id, { ...db, plan })).toBeNull();
      expect(plan).toHaveBeenCalledTimes(1);
    },
  );

  it("upgrades placeholders in order when images arrive and skips completed scenes", async () => {
    const story = await openApprovedStorybook(
      {
        ...draft,
        approvedTranscript: Array(4).fill("Grandmother pours tea on the veranda.").join("\n"),
      },
      "memory-upgrades",
      {
        save: async () => {},
        open: async () => {},
      },
    );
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
