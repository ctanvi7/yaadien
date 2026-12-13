import { afterEach, describe, expect, it, vi } from "vitest";
import {
  applyBackgroundPlan,
  finishApprovedStorybook,
  getTranscriptForReview,
  illustrateStorybook,
  openApprovedStorybook,
  PERSONAL_PLACEHOLDER,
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
    await vi.advanceTimersByTimeAsync(45_000);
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
    expect(initial.scenes.map((page) => page.placeholderImage)).toEqual(
      Array(initial.scenes.length).fill(PERSONAL_PLACEHOLDER),
    );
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

it.each([4, 5, 8, 12])(
  "adopts a %i-page plan and paints sequentially through a failed page",
  async (count) => {
    const story = await openApprovedStorybook(
      { ...draft, approvedTranscript: "We went home. It rained." },
      "memory-variable",
      { save: async () => {}, open: async () => {} },
    );
    const pages = Array.from({ length: count }, (_, i) => ({
      id: "duplicate",
      caption: "Tea " + i,
      originalCaption: "Tea " + i,
      startSec: i,
      endSec: i + 1,
      imagePrompt: "Grandmother pours tea",
      visualSpec: {
        action: "Grandmother pours tea",
        cast: "Grandmother",
        objects: ["tea"],
        setting: "",
        atmosphere: "",
        continuity: "",
      },
    }));
    const saved = applyBackgroundPlan(story, {
      title: "Tea",
      tags: ["tea"],
      era: "Home",
      visualGuide: "Tea",
      scenes: pages,
    });
    expect(new Set(saved.scenes.map((s) => s.id)).size).toBe(count);
    const dispatched: number[] = [];
    let running = 0,
      peak = 0;
    await illustrateStorybook(
      saved,
      async (_, index) => {
        dispatched.push(index);
        peak = Math.max(peak, ++running);
        await Promise.resolve();
        running--;
        return index === 0
          ? { ok: false, code: "UPSTREAM_ERROR", message: "failed" }
          : { ok: true, imageBase64: "YQ==", mimeType: "image/png" };
      },
      async (id, patch) => {
        Object.assign(
          saved.scenes.find((s) => s.id === id)!,
          patch,
        );
      },
    );
    expect(peak).toBe(1);
    expect(dispatched).toEqual(pages.map((_, i) => i));
    expect(saved.scenes[0]?.imageStatus).toBe("failed");
    expect(saved.scenes.slice(1).every((s) => s.imageBlob?.size)).toBe(true);
    expect(saved.audioBlob).toBe(story.audioBlob);
  },
);

it.each([
  ["very short", "Home.", 4],
  ["short", "Grandmother pours tea. I carry the cup to my father.", 4],
  [
    "medium",
    "We lived in Mysore. Our cousins arrived. Grandmother made pickle. We took a jar. She caught us.",
    5,
  ],
  [
    "long",
    "We packed our bags. Father drove us to the station. We boarded a train. Our cousins met us. We walked to the house. Grandmother made sweets. We drew rangoli. We lit lamps. Grandpa played the flute. We fell asleep.",
    10,
  ],
] as const)("creates a %s memory with valid pages", async (_, approvedTranscript, count) => {
  const book = await openApprovedStorybook({ ...draft, approvedTranscript }, "memory-length", {
    save: async () => {},
    open: async () => {},
  });
  expect(book.scenes).toHaveLength(count);
  expect(new Set(book.scenes.map((scene) => scene.id)).size).toBe(count);
  for (const [i, scene] of book.scenes.entries()) {
    expect(scene.caption.trim()).toBeTruthy();
    expect(approvedTranscript).toContain(scene.originalCaption);
    expect(scene.startSec).toBe(i ? book.scenes[i - 1]!.endSec : 0);
    expect(scene.endSec).toBeGreaterThan(scene.startSec);
    expect(scene.placeholderImage).toBe(PERSONAL_PLACEHOLDER);
  }
  expect(book.scenes.at(-1)?.endSec).toBe(draft.durationSec);
});

it("frames one remembered event four ways and retains it after an undersized plan", async () => {
  const approvedTranscript =
    "My grandmother and I sat outside every evening while she told me stories.";
  const book = await openApprovedStorybook({ ...draft, approvedTranscript }, "memory-evening", {
    save: async () => {},
    open: async () => {},
  });
  expect(book.scenes.map((s) => s.caption).join(" ")).toBe(approvedTranscript);
  expect(book.scenes).toHaveLength(4);
  expect(new Set(book.scenes.map((s) => s.visualSpec?.framing)).size).toBe(4);
  expect(book.scenes.every((s) => s.visualSpec?.sourceQuote === approvedTranscript)).toBe(true);
  for (const size of [2, 3]) {
    expect(
      applyBackgroundPlan(book, {
        title: "Evenings",
        era: book.era,
        tags: book.tags,
        visualGuide: book.visualGuide,
        scenes: book.scenes.slice(0, size),
      }),
    ).toBe(book);
  }
  const attempts: number[] = [];
  await illustrateStorybook(
    book,
    async (_, index) => {
      attempts.push(index);
      return { ok: true, imageBase64: "YQ==", mimeType: "image/png" };
    },
    async () => {},
  );
  expect(attempts).toEqual([0, 1, 2, 3]);
});

it("keeps ordered local beats within bounds regardless of speaking speed", async () => {
  for (const count of [2, 5, 8, 19]) {
    const approvedTranscript = Array.from(
      { length: count },
      (_, i) => `We visited house ${i}.`,
    ).join(" ");
    const book = await openApprovedStorybook(
      { ...draft, approvedTranscript, durationSec: count === 2 ? 480 : 120 },
      "memory-beats",
      { save: async () => {}, open: async () => {} },
    );
    expect(book.scenes).toHaveLength(Math.max(4, Math.min(12, count)));
    expect(book.scenes.map((s) => s.caption).join(" ")).toBe(approvedTranscript);
  }
});
