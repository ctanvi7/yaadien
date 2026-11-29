import { base64ToBlob } from "./audio-utils";
import { localVisualSpec } from "./local-visual-plan";
import type {
  PlanningDiagnostic,
  SceneImageResult,
  ScenePlanPayload,
  ScenePlanResult,
} from "./gemini-types";
import type {
  PersistedDraftRecord,
  PersistedPersonalStory,
  PersistedSceneRecord,
} from "./media-db";

export const TRANSCRIPTION_DEADLINE_MS = 12_000;
export const WATERCOLOR_PLACEHOLDERS = [
  "/illustrations/storybook-cottage.png",
  "/illustrations/banyan-tree.png",
  "/illustrations/mango-grove.png",
  "/illustrations/scene-lantern-evening.png",
];

class DeadlineError extends Error {}

export async function withinDeadline<T>(request: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      request,
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new DeadlineError("The provider did not finish in time.")),
          ms,
        );
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

export async function getTranscriptForReview<T extends { ok: boolean; message?: string }>(
  request: Promise<T>,
  ms = TRANSCRIPTION_DEADLINE_MS,
) {
  try {
    const result = await withinDeadline(request, ms);
    if (result.ok) return { mode: "automatic" as const, result };
    return {
      mode: "manual" as const,
      message: result.message ?? "Automatic transcription is unavailable.",
    };
  } catch {
    return {
      mode: "manual" as const,
      message: "Automatic transcription could not finish. Your original recording is still saved.",
    };
  }
}

type StoryDraft = Pick<
  PersistedDraftRecord,
  | "audioBlob"
  | "mimeType"
  | "durationSec"
  | "detectedLanguage"
  | "verbatimTranscript"
  | "approvedTranscript"
  | "summary"
  | "facts"
> & { segments?: PersistedDraftRecord["segments"] };

function fallbackPlan(transcript: string, duration: number): ScenePlanPayload {
  const words = transcript.trim().split(/\s+/);
  const paragraphs = transcript
    .split(/\n+/u)
    .map((line) => line.trim())
    .filter(Boolean);
  const sentences = transcript.split(/(?<=[.!?।])\s+/u);
  const beats =
    paragraphs.length === 4 ? paragraphs : sentences.length === 4 ? sentences : undefined;
  return {
    title: words.slice(0, 7).join(" ").slice(0, 90),
    era: "Family Memory",
    tags: ["Family Memory"],
    visualGuide: "Keep only the people, action, objects and setting described in the scene.",
    scenes: Array.from({ length: 4 }, (_, index) => {
      const start = Math.floor((index * words.length) / 4);
      const end = Math.floor(((index + 1) * words.length) / 4);
      const caption =
        (beats?.[index] ?? words.slice(start, end).join(" ")) ||
        words[Math.min(start, words.length - 1)] ||
        transcript;
      const visualSpec = localVisualSpec(caption.slice(0, 240));
      return {
        id: `scene-${index + 1}`,
        caption,
        originalCaption: caption,
        startSec: (index * duration) / 4,
        endSec: ((index + 1) * duration) / 4,
        imagePrompt: visualSpec?.action ?? "",
        ...(visualSpec ? { visualSpec } : {}),
      };
    }),
  };
}

function storyLanguage(text: string, hint: string) {
  if (!/^(Auto Detect|Original speech)$/i.test(hint)) return hint;
  const hindi = /[\u0900-\u097f]/u.test(text);
  const kannada = /[\u0c80-\u0cff]/u.test(text);
  return hindi && !kannada ? "Hindi" : kannada && !hindi ? "Kannada" : "Original speech";
}

export async function openApprovedStorybook(
  draft: StoryDraft,
  id: string,
  actions: {
    planInBackground?: boolean;
    save: (story: PersistedPersonalStory) => Promise<void>;
    open: (id: string) => Promise<void>;
  },
) {
  const verbatimTranscript = draft.verbatimTranscript ?? "";
  const approvedTranscript = draft.approvedTranscript?.trim() || verbatimTranscript.trim();
  if (!approvedTranscript) throw new Error("An approved transcript is required.");
  const duration = draft.durationSec;
  const plan = fallbackPlan(approvedTranscript, duration);
  const story: PersistedPersonalStory = {
    id,
    title: plan.title,
    storyteller: "Family Elder",
    language: storyLanguage(approvedTranscript, draft.detectedLanguage),
    era: plan.era,
    durationSec: duration,
    summary: draft.summary ?? approvedTranscript.slice(0, 350),
    tags: plan.tags,
    createdAt: new Date().toISOString(),
    isFavorite: false,
    isShared: false,
    audioBlob: draft.audioBlob,
    audioMimeType: draft.mimeType,
    verbatimTranscript,
    approvedTranscript,
    facts: draft.facts ?? [],
    visualGuide: plan.visualGuide,
    ...(draft.segments?.length ? { captionSegments: draft.segments } : {}),
    groundedVisuals: true,
    ...(actions.planInBackground
      ? { planning: "pending" as const, planningSegments: draft.segments }
      : {}),
    scenes: plan.scenes.map((scene, index) => ({
      ...scene,
      id: `scene-${index + 1}`,
      imageStatus: "fallback",
      placeholderImage: WATERCOLOR_PLACEHOLDERS[index]!,
    })),
  };
  await actions.save(story);
  await actions.open(story.id);
  return story;
}

// Keep the listening timeline and original captions stable while upgrading art.
export function applyBackgroundPlan(story: PersistedPersonalStory, plan: ScenePlanPayload) {
  return {
    ...story,
    visualGuide: plan.visualGuide,
    scenes: story.scenes.map((scene, index) => {
      if (
        scene.manuallyRequested ||
        scene.imageCorrection ||
        scene.imageStatus !== "fallback" ||
        scene.imageBlob
      )
        return scene;
      const planned = plan.scenes[index];
      return planned?.visualSpec
        ? { ...scene, imagePrompt: planned.imagePrompt, visualSpec: planned.visualSpec }
        : scene;
    }),
  };
}

export async function finishApprovedStorybook(
  id: string,
  actions: {
    claim: (id: string) => Promise<PersistedPersonalStory | null>;
    complete: (
      id: string,
      update: (story: PersistedPersonalStory) => PersistedPersonalStory,
      failed: boolean,
    ) => Promise<PersistedPersonalStory | null>;
    plan: (story: PersistedPersonalStory) => Promise<ScenePlanResult>;
    onPlanning?: (diagnostic: PlanningDiagnostic) => void;
  },
) {
  const story = await actions.claim(id);
  if (!story) return null;
  let result: ScenePlanResult;
  try {
    // The server accepts a text timeout up to five minutes. Allow transport overhead.
    result = await withinDeadline(actions.plan(story), 310_000);
  } catch (error) {
    result = {
      ok: false,
      code: "UPSTREAM_ERROR",
      planningFailure: error instanceof DeadlineError ? "client-deadline" : "transport",
      message: "Scene planning did not complete.",
    };
  }
  const saved = await actions.complete(
    id,
    (latest) =>
      result.ok && latest.approvedTranscript === story.approvedTranscript
        ? applyBackgroundPlan(latest, result.data)
        : latest,
    !result.ok,
  );
  actions.onPlanning?.(
    result.ok
      ? { outcome: "structured" }
      : {
          outcome: "fallback",
          category: result.planningFailure ?? "provider-error",
          localVisualPages: (saved ?? story).scenes.filter((scene) => scene.visualSpec).length,
        },
  );
  return saved;
}

const activePreparations = new Set<string>();

export async function withStoryPreparation(id: string, prepare: () => Promise<void>) {
  if (activePreparations.has(id)) return;
  activePreparations.add(id);
  try {
    await prepare();
  } finally {
    activePreparations.delete(id);
  }
}

export function isPreparingStory(id: string) {
  return activePreparations.has(id);
}

export function getStoryPreparation(story: PersistedPersonalStory, active: boolean) {
  const ready = story.scenes.filter(
    (scene) => scene.imageStatus === "ready" && Boolean(scene.imageBlob?.size),
  ).length;
  if (story.scenes.length === 4 && ready === 4) return { state: "complete", ready } as const;
  if (active) {
    return {
      state:
        story.planning === "finished" || story.planning === "failed" ? "illustrating" : "planning",
      ready,
    } as const;
  }
  return { state: ready ? "partial" : "failed", ready } as const;
}

const activeIllustrations = new Set<string>();

export function isIllustratingStory(id: string) {
  return activeIllustrations.has(id);
}

export async function illustrateStorybook(
  story: PersistedPersonalStory,
  generate: (scene: PersistedSceneRecord, index: number) => Promise<SceneImageResult>,
  saveScene: (id: string, patch: Partial<PersistedSceneRecord>) => Promise<void>,
  claimScene?: (id: string) => Promise<boolean>,
) {
  if (isIllustratingStory(story.id)) return;
  activeIllustrations.add(story.id);
  const deadline = Date.now() + 120_000;
  try {
    for (const [index, scene] of story.scenes.entries()) {
      if (Date.now() >= deadline) break;
      if (scene.imageStatus === "ready" || !scene.imagePrompt) continue;
      try {
        if (claimScene) {
          if (!(await claimScene(scene.id))) continue;
        } else {
          await saveScene(scene.id, { imageStatus: "generating" });
        }
        const result = await generate(scene, index);
        if (result.ok) {
          await saveScene(scene.id, {
            imageStatus: "ready",
            imageBlob: base64ToBlob(result.imageBase64, result.mimeType),
            imageMimeType: result.mimeType,
            imageError: "",
          });
          continue;
        }
        await saveScene(scene.id, { imageStatus: "failed", imageError: result.message });
        if (
          [
            "AI_NOT_CONFIGURED",
            "IMAGE_RATE_LIMITED",
            "IMAGE_QUOTA_EXHAUSTED",
            "IMAGE_BUSY",
          ].includes(result.code)
        )
          break;
      } catch {
        await saveScene(scene.id, { imageStatus: "failed" }).catch(() => {});
        // The saved placeholder remains playable.
        break;
      }
    }
  } finally {
    activeIllustrations.delete(story.id);
  }
}
