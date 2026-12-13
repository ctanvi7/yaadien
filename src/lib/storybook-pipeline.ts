import { MIN_STORY_SCENES, MAX_STORY_SCENES } from "./story-limits";
import { storyEvent } from "./story-events";
import { YAADEIN_ART_BIBLE } from "./watercolor-prompt";
import { fallbackStoryTitle, storyLanguage } from "./story-language";
import { base64ToBlob } from "./audio-utils";
import {
  buildLocalCharacterBible,
  planLocalVisualBeats,
  scopeLocalCharacters,
} from "./local-visual-plan";
import type {
  PlanningDiagnostic,
  SceneImageResult,
  ScenePlanPayload,
  ScenePlanResult,
} from "./gemini-types";
import { IMAGE_REQUEST_BUDGET_MS } from "./media-db";
import type {
  PersistedDraftRecord,
  PersistedPersonalStory,
  PersistedSceneRecord,
} from "./media-db";

const DEFAULT_TRANSCRIPTION_CLIENT_TIMEOUT_MS = 45_000;
export const PERSONAL_PLACEHOLDER = "/illustrations/unpainted-page.svg";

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

export async function getTranscriptForReview<
  T extends { ok: boolean; message?: string; code?: string; partialTranscript?: string },
>(request: Promise<T>, ms = DEFAULT_TRANSCRIPTION_CLIENT_TIMEOUT_MS) {
  try {
    const result = await withinDeadline(request, ms);
    if (result.ok) return { mode: "automatic" as const, result };
    return {
      mode: "manual" as const,
      message: result.message ?? "Automatic transcription is unavailable.",
      retryable: result.code === "INVALID_RESPONSE" || result.code === "TRANSCRIPTION_UNAVAILABLE",
      code: result.code,
      partial: result.partialTranscript,
    };
  } catch {
    return {
      mode: "manual" as const,
      message: "Automatic transcription did not finish.",
      retryable: false,
      code: "CLIENT_TIMEOUT",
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

function fallbackPlan(transcript: string, duration: number, language: string): ScenePlanPayload {
  const beats = planLocalVisualBeats(transcript, duration);
  return {
    title: fallbackStoryTitle(transcript, language),
    era: "Family Memory",
    tags: ["Family Memory"],
    visualGuide: "Keep only the people, action, objects and setting described in the scene.",
    scenes: beats.map(({ caption, visualSpec }, index) => {
      return {
        id: `scene-${index + 1}`,
        caption,
        originalCaption: caption,
        startSec: (index * duration) / beats.length,
        endSec: ((index + 1) * duration) / beats.length,
        imagePrompt: visualSpec?.action ?? "",
        ...(visualSpec ? { visualSpec } : {}),
      };
    }),
  };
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
  const language = storyLanguage(approvedTranscript, draft.detectedLanguage);
  const started = Date.now();
  storyEvent("fallback_planning_started", id, started, "LOCAL", false, true);
  const plan = fallbackPlan(approvedTranscript, duration, language);
  const illustrated = plan.scenes.filter((scene) => scene.visualSpec).length;
  storyEvent(
    illustrated === plan.scenes.length
      ? "fallback_planning_succeeded"
      : "fallback_planning_insufficient_evidence",
    id,
    started,
    `READY_${illustrated}_OF_${plan.scenes.length}`,
    false,
    illustrated > 0,
  );
  const characterBible = buildLocalCharacterBible(plan.scenes);
  const story: PersistedPersonalStory = {
    id,
    title: plan.title,
    storyteller: "Family Elder",
    language,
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
    artBible: YAADEIN_ART_BIBLE,
    characterBible,
    visualGuide: plan.visualGuide,
    ...(draft.segments?.length ? { captionSegments: draft.segments } : {}),
    groundedVisuals: true,
    ...(actions.planInBackground
      ? { planning: "pending" as const, planningSegments: draft.segments }
      : {}),
    scenes: plan.scenes.map((scene, index) => ({
      ...scene,
      ...(scene.visualSpec
        ? { visualSpec: scopeLocalCharacters(scene.visualSpec, characterBible) }
        : {}),
      id: `scene-${index + 1}`,
      imageStatus: "fallback",
      placeholderImage: PERSONAL_PLACEHOLDER,
    })),
  };
  await actions.save(story);
  await actions.open(story.id);
  return story;
}

// A manual edit or existing artwork pins the local timeline.
export function applyBackgroundPlan(
  story: PersistedPersonalStory,
  plan: ScenePlanPayload,
): PersistedPersonalStory {
  if (plan.scenes.length < MIN_STORY_SCENES || plan.scenes.length > MAX_STORY_SCENES) return story;
  const pinned = story.scenes.some(
    (scene) =>
      scene.manuallyRequested ||
      scene.imageCorrection ||
      scene.imageBlob ||
      scene.imageStatus !== "fallback",
  );
  if (pinned && story.scenes.length !== plan.scenes.length) return story;
  return {
    ...story,
    tags: [...new Set([...story.tags, ...plan.tags])],
    title:
      plan.title.trim().replace(/\s+/g, " ").length <= 65 &&
      plan.title.trim().split(/\s+/).length <= 12 &&
      !/[.…]$/u.test(plan.title.trim())
        ? plan.title.trim() || story.title
        : story.title,
    artBible: story.artBible ?? YAADEIN_ART_BIBLE,
    characterBible: (plan.characters ?? []).map(
      ({ sourceQuote: _evidence, ...profile }) => profile,
    ),
    visualGuide: plan.visualGuide,
    scenes: !pinned
      ? plan.scenes.map((page, index) => ({
          ...page,
          id: `scene-${index + 1}`,
          imageStatus: "fallback" as const,
          placeholderImage: PERSONAL_PLACEHOLDER,
        }))
      : story.scenes.map((scene, index) => {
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
  const started = Date.now();
  storyEvent("planning_claimed", id, started, "CLAIMED", false, true);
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
  storyEvent(
    result.ok ? "planning_succeeded" : "planning_failed",
    id,
    started,
    result.ok ? "STRUCTURED" : (result.planningFailure ?? result.code),
    (result.planningRequest?.attempts ?? 0) > 0,
    Boolean(saved),
  );
  const request = result.planningRequest ? { request: result.planningRequest } : {};
  actions.onPlanning?.(
    result.ok
      ? { outcome: "structured", ...request }
      : {
          outcome: "fallback",
          ...request,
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
  if (story.scenes.length > 0 && ready === story.scenes.length)
    return { state: "complete", ready } as const;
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

const BATCH_STOP_CODES = new Set([
  "AI_NOT_CONFIGURED",
  "IMAGE_RATE_LIMITED",
  "IMAGE_QUOTA_EXHAUSTED",
  "IMAGE_BUSY",
]);

export async function illustrateStorybook(
  story: PersistedPersonalStory,
  generate: (scene: PersistedSceneRecord, index: number) => Promise<SceneImageResult>,
  saveScene: (
    id: string,
    patch: Partial<PersistedSceneRecord>,
    unstarted?: boolean,
  ) => Promise<void | boolean>,
  claimScene?: (id: string) => Promise<boolean>,
  imageAvailable = true,
) {
  if (isIllustratingStory(story.id)) return;
  activeIllustrations.add(story.id);
  const batchStarted = Date.now();
  let ready = story.scenes.filter(
    (scene) => scene.imageStatus === "ready" && scene.imageBlob?.size,
  ).length;
  // Reserve one full request window per page. The browser window includes
  // provider timeout, optional review/repair and time to return the result.
  const batchBudgetMs = story.scenes.length * IMAGE_REQUEST_BUDGET_MS;
  const deadline = batchStarted + batchBudgetMs;
  let stop: string | undefined = imageAvailable ? undefined : "AI_NOT_CONFIGURED";
  try {
    for (const [index, scene] of story.scenes.entries()) {
      if (
        scene.imageStatus !== "fallback" ||
        scene.imageBlob ||
        scene.manuallyRequested ||
        scene.imageCorrection
      )
        continue;
      const attempt = (outcome: string, started?: number) => ({
        outcome,
        requestDispatched: started !== undefined,
        elapsedMs: started === undefined ? 0 : Date.now() - started,
        batchElapsedMs: Date.now() - batchStarted,
        batchBudgetMs,
      });
      const spec = scene.visualSpec;
      const usablePrompt =
        scene.imagePrompt.trim() &&
        (!story.groundedVisuals ||
          (spec?.action.trim() && !/[\u0900-\u097f\u0c80-\u0cff]/u.test(scene.imagePrompt)));
      const skip = !usablePrompt
        ? "NO_SCENE_PROMPT"
        : (stop ?? (Date.now() >= deadline ? "BATCH_BUDGET_EXHAUSTED" : undefined));
      if (skip) {
        storyEvent("image_request_failed", story.id, batchStarted, skip, false, true, index + 1);
        await saveScene(
          scene.id,
          {
            imageStatus: "failed",
            imageError:
              skip === "NO_SCENE_PROMPT"
                ? "This page needs an illustration description. Your original audio is ready."
                : "This page wasn’t sent for painting. Your original audio is ready.",
            imageAttempt: attempt(skip),
          },
          true,
        ).catch(() => {});
        continue;
      }

      let started: number | undefined;
      let claimed = false;
      let resultReceived = false;
      let decoding = false;
      try {
        if (claimScene) {
          if (!(await claimScene(scene.id))) continue;
        } else {
          await saveScene(scene.id, { imageStatus: "generating" });
        }
        claimed = true;
        const remaining = deadline - Date.now();
        if (remaining <= 0) {
          stop = "BATCH_BUDGET_EXHAUSTED";
          await saveScene(scene.id, {
            imageStatus: "failed",
            imageError: "Painting time ran out. Your original audio is ready.",
            imageAttempt: attempt(stop),
          });
          continue;
        }
        started = Date.now();
        storyEvent("image_request_started", story.id, started, "DISPATCHED", true, true, index + 1);
        const result = await withinDeadline(
          generate(scene, index),
          Math.min(remaining, IMAGE_REQUEST_BUDGET_MS),
        );
        resultReceived = true;
        if (result.ok) {
          storyEvent(
            "image_request_succeeded",
            story.id,
            started,
            "RESPONSE",
            true,
            true,
            index + 1,
          );
          decoding = true;
          const imageBlob = base64ToBlob(result.imageBase64, result.mimeType);
          if (!imageBlob.size) throw new Error("Empty illustration");
          decoding = false;
          const persisted = await saveScene(scene.id, {
            imageStatus: "ready",
            imageBlob,
            imageMimeType: result.mimeType,
            imageError: "",
            imageAttempt: attempt("READY", started),
          });
          if (persisted !== false) ready++;
          storyEvent(
            persisted === false ? "image_save_failed" : "image_save_succeeded",
            story.id,
            started,
            persisted === false ? "STALE_CLAIM" : "READY",
            true,
            true,
            index + 1,
          );
          continue;
        }
        if (BATCH_STOP_CODES.has(result.code)) stop = result.code;
        storyEvent("image_request_failed", story.id, started, result.code, true, !stop, index + 1);
        await saveScene(scene.id, {
          imageStatus: "failed",
          imageError: result.message,
          imageAttempt: attempt(result.code, started),
        });
      } catch (error) {
        const outcome =
          error instanceof DeadlineError
            ? Date.now() >= deadline
              ? "BATCH_BUDGET_EXHAUSTED"
              : "CLIENT_IMAGE_TIMEOUT"
            : decoding
              ? "IMAGE_DECODE_FAILED"
              : resultReceived || !claimed
                ? "IMAGE_SAVE_FAILED"
                : "IMAGE_REQUEST_INTERRUPTED";
        // Avoid starting another page when the previous server call could still be running.
        if (!decoding) stop = outcome;
        storyEvent(
          outcome === "IMAGE_SAVE_FAILED" ? "image_save_failed" : "image_request_failed",
          story.id,
          started ?? batchStarted,
          outcome,
          started !== undefined,
          !stop,
          index + 1,
        );
        await saveScene(
          scene.id,
          {
            imageStatus: "failed",
            imageError: "Painting was interrupted. Your original audio is ready.",
            imageAttempt: attempt(outcome, started),
          },
          !claimed,
        ).catch(() => {});
      }
    }
  } finally {
    if (stop) storyEvent("image_batch_stopped", story.id, batchStarted, stop, false, false);
    storyEvent(
      ready === story.scenes.length ? "storybook_ready" : "storybook_partial",
      story.id,
      batchStarted,
      `READY_${ready}_OF_${story.scenes.length}`,
      false,
      true,
    );
    activeIllustrations.delete(story.id);
  }
}
