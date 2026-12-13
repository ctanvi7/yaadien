import type {
  SceneVisualSpec,
  StoryArtBible,
  StoryCharacter,
  TranscriptSegment,
} from "./gemini-types";

const DB_NAME = "yaadein-media-v1";
const DB_VERSION = 1;
const DRAFTS_STORE = "drafts";
const STORIES_STORE = "stories";
const CURRENT_DRAFT_KEY = "current";

export const IMAGE_REQUEST_BUDGET_MS = 90_000;

export interface ImageAttempt {
  outcome: string;
  requestDispatched: boolean;
  elapsedMs: number;
  batchElapsedMs: number;
  batchBudgetMs: number;
}

export type SceneImageStatus = "ready" | "generating" | "failed" | "fallback";

export interface PersistedDraftRecord {
  id: string;
  audioBlob: Blob;
  mimeType: string;
  durationSec: number;
  source: "recording" | "upload";
  fileName?: string;
  detectedLanguage: string;
  recordedAt: string;
  transcriptionState?: "started" | "settled" | "manual";
  transcriptionAttempt?: string;
  languageHint?: string;
  verbatimTranscript?: string;
  approvedTranscript?: string;
  englishTranslation?: string;
  summary?: string;
  facts?: string[];
  clarifier?: string | null;
  segments?: TranscriptSegment[];
  corrected?: boolean;
}

export interface PersistedSceneRecord {
  id: string;
  caption: string;
  originalCaption: string;
  startSec: number;
  endSec: number;
  imagePrompt: string;
  visualSpec?: SceneVisualSpec | undefined;
  imageCorrection?: string;
  manuallyRequested?: boolean;
  automaticImageStartedAt?: number;
  placeholderImage?: string;
  imageStatus: SceneImageStatus;
  imageBlob?: Blob;
  imageMimeType?: string;
  imageError?: string;
  imageAttempt?: ImageAttempt;
}

export interface PersistedPersonalStory {
  id: string;
  title: string;
  storyteller: string;
  language: string;
  era: string;
  durationSec: number;
  summary: string;
  tags: string[];
  createdAt: string;
  isFavorite: boolean;
  isShared: boolean;
  audioBlob: Blob;
  audioMimeType: string;
  verbatimTranscript: string;
  approvedTranscript: string;
  facts: string[];
  visualGuide: string;
  artBible?: StoryArtBible;
  characterBible?: StoryCharacter[];
  groundedVisuals?: boolean;
  planning?: "pending" | "started" | "finished" | "failed";
  captionSegments?: TranscriptSegment[];
  illustrationBatchStartedAt?: number;
  illustrationState?: "queued" | "started" | "finished";
  planningSegments?: TranscriptSegment[] | undefined;
  scenes: PersistedSceneRecord[];
}

function openDb(): Promise<IDBDatabase> {
  if (typeof indexedDB === "undefined") {
    return Promise.reject(new Error("IndexedDB is unavailable in this environment."));
  }
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(DRAFTS_STORE)) {
        db.createObjectStore(DRAFTS_STORE, { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains(STORIES_STORE)) {
        db.createObjectStore(STORIES_STORE, { keyPath: "id" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Failed to open IndexedDB."));
  });
}

function runTx<T>(
  storeName: string,
  mode: IDBTransactionMode,
  fn: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  return openDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const tx = db.transaction(storeName, mode);
        const store = tx.objectStore(storeName);
        const req = fn(store);

        req.onerror = () => reject(req.error ?? new Error("IndexedDB request failed."));
        tx.oncomplete = () => {
          db.close();
          resolve(req.result);
        };
        tx.onabort = () => {
          db.close();
          reject(tx.error ?? new Error("IndexedDB transaction aborted."));
        };
        tx.onerror = () => {
          db.close();
          reject(tx.error ?? new Error("IndexedDB transaction failed."));
        };
      }),
  );
}

export async function saveDraftMedia(
  draft: Omit<PersistedDraftRecord, "id">,
): Promise<PersistedDraftRecord> {
  const record: PersistedDraftRecord = { ...draft, id: CURRENT_DRAFT_KEY };
  await runTx(DRAFTS_STORE, "readwrite", (store) => store.put(record));
  return record;
}

export async function patchDraftMedia(
  patch: Partial<Omit<PersistedDraftRecord, "id">>,
  allowed: (draft: PersistedDraftRecord) => boolean,
): Promise<PersistedDraftRecord | null> {
  let saved: PersistedDraftRecord | null = null;
  await runTx(DRAFTS_STORE, "readwrite", (store) => {
    const request = store.get(CURRENT_DRAFT_KEY);
    request.addEventListener("success", () => {
      const draft = request.result as PersistedDraftRecord | undefined;
      if (draft && allowed(draft)) {
        saved = { ...draft, ...patch };
        store.put(saved);
      }
    });
    return request;
  });
  return saved;
}

export async function loadDraftMedia(): Promise<PersistedDraftRecord | null> {
  if (typeof indexedDB === "undefined") return null;
  try {
    const result = await runTx<PersistedDraftRecord | undefined>(
      DRAFTS_STORE,
      "readonly",
      (store) => store.get(CURRENT_DRAFT_KEY),
    );
    return hasAudio(result) ? result : null;
  } catch {
    return null;
  }
}

export async function clearDraftMedia(): Promise<void> {
  if (typeof indexedDB === "undefined") return;
  try {
    await runTx(DRAFTS_STORE, "readwrite", (store) => store.delete(CURRENT_DRAFT_KEY));
  } catch {
    // ignore
  }
}

export async function savePersonalStory(story: PersistedPersonalStory): Promise<void> {
  await runTx(STORIES_STORE, "readwrite", (store) => store.put(story));
}

/** Delete the entire personal story record, including its recorded audio and image blobs. */
export async function deletePersonalStory(id: string): Promise<void> {
  await runTx(STORIES_STORE, "readwrite", (store) => store.delete(id));
}

export async function savePersonalStoryIfAbsent(story: PersistedPersonalStory) {
  const existing = await runTx(STORIES_STORE, "readwrite", (store) => {
    const request = store.get(story.id);
    request.addEventListener("success", () => {
      if (request.result === undefined) store.add(story);
    });
    return request;
  });
  if (existing === undefined) return story;
  if (!isPersonalStory(existing)) throw new Error("Saved story is unavailable.");
  return existing;
}

function hasAudio(record: unknown): record is { audioBlob: Blob; durationSec: number } {
  if (!record || typeof record !== "object") return false;
  const { audioBlob, durationSec } = record as { audioBlob?: unknown; durationSec?: unknown };
  return (
    audioBlob instanceof Blob &&
    audioBlob.size > 0 &&
    typeof durationSec === "number" &&
    Number.isFinite(durationSec) &&
    durationSec > 0
  );
}

function isPersonalStory(record: unknown): record is PersistedPersonalStory {
  if (!hasAudio(record)) return false;
  const story = record as PersistedPersonalStory;
  return (
    typeof story.id === "string" &&
    !!story.id &&
    typeof story.title === "string" &&
    typeof story.createdAt === "string" &&
    Array.isArray(story.tags) &&
    story.tags.every((tag) => typeof tag === "string") &&
    Array.isArray(story.scenes) &&
    story.scenes.length > 0 &&
    story.scenes.every(
      (scene) =>
        scene &&
        typeof scene.id === "string" &&
        typeof scene.caption === "string" &&
        typeof scene.originalCaption === "string" &&
        Number.isFinite(scene.startSec) &&
        Number.isFinite(scene.endSec) &&
        (!scene.imageBlob || scene.imageBlob instanceof Blob),
    )
  );
}

export async function loadPersonalStories(): Promise<PersistedPersonalStory[]> {
  if (typeof indexedDB === "undefined") return [];
  try {
    const all = await runTx<PersistedPersonalStory[]>(STORIES_STORE, "readonly", (store) =>
      store.getAll(),
    );
    return all.filter(isPersonalStory).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  } catch {
    return [];
  }
}

export async function loadPersonalStoryById(id: string): Promise<PersistedPersonalStory | null> {
  if (typeof indexedDB === "undefined") return null;
  try {
    const item = await runTx<PersistedPersonalStory | undefined>(
      STORIES_STORE,
      "readonly",
      (store) => store.get(id),
    );
    return isPersonalStory(item) ? item : null;
  } catch {
    return null;
  }
}

async function patchSavedStory(
  id: string,
  patch: (story: PersistedPersonalStory) => PersistedPersonalStory | null,
): Promise<PersistedPersonalStory | null> {
  let updated: PersistedPersonalStory | null = null;
  await runTx(STORIES_STORE, "readwrite", (store) => {
    const request = store.get(id);
    request.onsuccess = () => {
      if (!isPersonalStory(request.result)) {
        store.transaction.abort();
        return;
      }
      updated = patch(request.result);
      if (updated) store.put(updated);
    };
    return request;
  });
  return updated;
}

export function claimStoryPlanning(id: string) {
  return patchSavedStory(id, (story) =>
    story.planning === "pending" ? { ...story, planning: "started" } : null,
  );
}

export function completeStoryPlanning(
  id: string,
  apply: (story: PersistedPersonalStory) => PersistedPersonalStory,
  failed: boolean,
) {
  return patchSavedStory(id, (story) =>
    story.planning === "started"
      ? {
          ...apply(story),
          planning: failed ? "failed" : "finished",
          illustrationState: "queued",
          planningSegments: undefined,
        }
      : null,
  );
}

export function claimIllustrationBatch(id: string) {
  return patchSavedStory(id, (story) =>
    story.illustrationState === "queued"
      ? { ...story, illustrationState: "started", illustrationBatchStartedAt: Date.now() }
      : null,
  );
}

export async function finishIllustrationBatch(id: string, startedAt: number) {
  await patchSavedStory(id, (story) =>
    story.illustrationState === "started" && story.illustrationBatchStartedAt === startedAt
      ? { ...story, illustrationState: "finished" }
      : null,
  );
}

export function claimAutomaticStoryImage(id: string, sceneId: string, batchStartedAt: number) {
  return patchSavedStory(id, (story) => {
    const scene = story.scenes.find((entry) => entry.id === sceneId);
    if (
      story.illustrationState !== "started" ||
      story.illustrationBatchStartedAt !== batchStartedAt ||
      !scene ||
      scene.imageStatus !== "fallback" ||
      scene.manuallyRequested ||
      scene.imageCorrection
    )
      return null;
    return {
      ...story,
      scenes: story.scenes.map((entry) =>
        entry.id === sceneId
          ? { ...entry, imageStatus: "generating", automaticImageStartedAt: Date.now() }
          : entry,
      ),
    };
  });
}

export function markManualStoryImage(id: string, sceneId: string) {
  return patchSavedStory(id, (story) => {
    const scene = story.scenes.find((entry) => entry.id === sceneId);
    if (
      !scene ||
      (scene.imageStatus === "generating" &&
        Date.now() - (scene.automaticImageStartedAt ?? 0) < IMAGE_REQUEST_BUDGET_MS)
    )
      return null;
    return {
      ...story,
      scenes: story.scenes.map((entry) =>
        entry.id === sceneId ? { ...entry, manuallyRequested: true } : entry,
      ),
    };
  });
}

export async function updatePersonalStoryFavorite(id: string, isFavorite: boolean): Promise<void> {
  await patchSavedStory(id, (story) => ({ ...story, isFavorite }));
}

export async function updatePersonalStoryScene(
  storyId: string,
  sceneId: string,
  patch: Partial<PersistedSceneRecord>,
  automatic: boolean | number | "unstarted" = false,
): Promise<boolean> {
  const updated = await patchSavedStory(storyId, (story) => {
    const scene = story.scenes.find((entry) => entry.id === sceneId);
    if (
      !scene ||
      (automatic &&
        (scene.manuallyRequested ||
          scene.imageCorrection ||
          scene.imageBlob ||
          (typeof automatic === "number" && scene.automaticImageStartedAt !== automatic) ||
          scene.imageStatus !== (automatic === "unstarted" ? "fallback" : "generating")))
    )
      return null;
    return {
      ...story,
      scenes: story.scenes.map((entry) => (entry.id === sceneId ? { ...entry, ...patch } : entry)),
    };
  });
  return Boolean(updated);
}
