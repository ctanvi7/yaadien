import { base64ToBlob } from "./audio-utils";
import type { SceneImageResult, ScenePlanPayload, ScenePlanResult } from "./gemini-types";
import type {
  PersistedDraftRecord,
  PersistedPersonalStory,
  PersistedSceneRecord,
} from "./media-db";

export const TRANSCRIPTION_DEADLINE_MS = 12_000;
export const PLANNING_DEADLINE_MS = 5_000;
export const WATERCOLOR_PLACEHOLDERS = [
  "/illustrations/storybook-cottage.png",
  "/illustrations/banyan-tree.png",
  "/illustrations/mango-grove.png",
  "/illustrations/scene-lantern-evening.png",
];

export async function withinDeadline<T>(request: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      request,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("The provider did not finish in time.")), ms);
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
>;

function fallbackPlan(transcript: string, duration: number): ScenePlanPayload {
  const words = transcript.trim().split(/\s+/);
  return {
    title: words.slice(0, 7).join(" ").slice(0, 90),
    era: "Family Memory",
    tags: ["Family Memory"],
    visualGuide: "Keep only the people, action, objects and setting described in the scene.",
    scenes: Array.from({ length: 4 }, (_, index) => {
      const start = Math.floor((index * words.length) / 4);
      const end = Math.floor(((index + 1) * words.length) / 4);
      const caption = (
        words.slice(start, end).join(" ") ||
        words[Math.min(start, words.length - 1)] ||
        transcript
      ).slice(0, 240);
      return {
        id: `scene-${index + 1}`,
        caption,
        originalCaption: caption,
        startSec: (index * duration) / 4,
        endSec: ((index + 1) * duration) / 4,
        imagePrompt: caption,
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
    plan?: () => Promise<ScenePlanResult>;
    save: (story: PersistedPersonalStory) => Promise<void>;
    open: (id: string) => Promise<void>;
    illustrate?: (story: PersistedPersonalStory) => void;
  },
) {
  const verbatimTranscript = draft.verbatimTranscript ?? "";
  const approvedTranscript = draft.approvedTranscript?.trim() || verbatimTranscript.trim();
  if (!approvedTranscript) throw new Error("An approved transcript is required.");
  const duration = draft.durationSec;
  let providerPlan: ScenePlanResult | undefined;
  if (actions.plan) {
    try {
      providerPlan = await withinDeadline(actions.plan(), PLANNING_DEADLINE_MS);
    } catch {
      // The local plan is sufficient to open the storybook.
    }
  }
  const plan = providerPlan?.ok ? providerPlan.data : fallbackPlan(approvedTranscript, duration);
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
    groundedVisuals: true,
    scenes: plan.scenes.map((scene, index) => ({
      ...scene,
      id: `scene-${index + 1}`,
      imageStatus: "fallback",
      placeholderImage: WATERCOLOR_PLACEHOLDERS[index]!,
    })),
  };
  await actions.save(story);
  await actions.open(story.id);
  actions.illustrate?.(story);
  return story;
}

const activeIllustrations = new Set<string>();

export function isIllustratingStory(id: string) {
  return activeIllustrations.has(id);
}

export async function illustrateStorybook(
  story: PersistedPersonalStory,
  generate: (scene: PersistedSceneRecord, index: number) => Promise<SceneImageResult>,
  saveScene: (id: string, patch: Partial<PersistedSceneRecord>) => Promise<void>,
) {
  if (isIllustratingStory(story.id)) return;
  activeIllustrations.add(story.id);
  const deadline = Date.now() + 120_000;
  try {
    for (const [index, scene] of story.scenes.entries()) {
      if (Date.now() >= deadline) break;
      if (scene.imageStatus === "ready" || !scene.imagePrompt) continue;
      try {
        await saveScene(scene.id, { imageStatus: "generating" });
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
