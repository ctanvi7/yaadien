import { storyEvent } from "./story-events";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  claimAutomaticStoryImage,
  claimIllustrationBatch,
  finishIllustrationBatch,
  claimStoryPlanning,
  deletePersonalStory,
  completeStoryPlanning,
  clearDraftMedia,
  loadDraftMedia,
  patchDraftMedia,
  loadPersonalStories,
  saveDraftMedia,
  savePersonalStory,
  savePersonalStoryIfAbsent,
  updatePersonalStoryFavorite,
  updatePersonalStoryScene,
  type PersistedDraftRecord,
  type PersistedPersonalStory,
  type PersistedSceneRecord,
} from "./media-db";
import { generateSceneImageFn, generateStoryScenesFn, getAiStatusFn } from "./gemini.functions";
import {
  recordIllustrationDiagnostics,
  recordPlanningDiagnostic,
} from "./illustration-diagnostics";
import {
  finishApprovedStorybook,
  illustrateStorybook,
  withinDeadline,
  withStoryPreparation,
  PERSONAL_PLACEHOLDER,
} from "./storybook-pipeline";
import { AUTO_LANGUAGE } from "./story-language";
import { INITIAL_STORIES, type StoryItem, type StoryScene } from "./story-data";

export interface RecordedDraft {
  languageHint?: string;
  transcriptionState?: PersistedDraftRecord["transcriptionState"];
  audioBlob: Blob;
  mimeType: string;
  durationSec: number;
  source: "recording" | "upload";
  fileName?: string;
  detectedLanguage: string;
  audioUrl: string;
  recordedAt: string;
  verbatimTranscript?: string;
  approvedTranscript?: string;
  englishTranslation?: string;
  summary?: string;
  facts?: string[];
  clarifier?: string | null;
  segments?: PersistedDraftRecord["segments"];
  corrected?: boolean;
}

export interface StorybookSettings {
  originalLanguage: string;
  translationLanguage: string;
  selectedInputLanguage: string;
  familyHelperMode: boolean;
  screenOffAudio: boolean;
  gentleAnimations: boolean;
  autoPlayStories: boolean;
}

const DEFAULT_SETTINGS: StorybookSettings = {
  originalLanguage: "Kannada",
  translationLanguage: "English",
  selectedInputLanguage: AUTO_LANGUAGE,
  familyHelperMode: false,
  screenOffAudio: true,
  gentleAnimations: true,
  autoPlayStories: false,
};

const STORAGE_KEYS = {
  stories: "yaadein.stories.v1",
  settings: "yaadein.settings.v1",
};

interface StorybookContextValue {
  stories: StoryItem[];
  storiesReady: boolean;
  settings: StorybookSettings;
  draft: RecordedDraft | null;
  draftReady: boolean;
  toggleFavorite: (storyId: string) => void;
  removePersonalStory: (storyId: string) => Promise<void>;
  updateSettings: (patch: Partial<StorybookSettings>) => void;
  saveDraft: (draft: Omit<PersistedDraftRecord, "id"> | null) => Promise<void>;
  patchDraft: (
    patch: Partial<Omit<PersistedDraftRecord, "id">>,
    allowed?: (draft: PersistedDraftRecord) => boolean,
  ) => Promise<boolean>;
  persistPersonalStory: (story: PersistedPersonalStory) => Promise<void>;
  patchPersonalStoryScene: (
    storyId: string,
    sceneId: string,
    patch: Partial<PersistedSceneRecord>,
  ) => Promise<boolean>;
  getStoryById: (id: string) => StoryItem | undefined;
}

const StorybookContext = createContext<StorybookContextValue | null>(null);

function hydratePersonalStory(
  record: PersistedPersonalStory,
  registerUrl: (url: string) => void,
): StoryItem {
  const audioUrl = URL.createObjectURL(record.audioBlob);
  registerUrl(audioUrl);

  const scenes: StoryScene[] = record.scenes.map((scene) => {
    let image = "";
    if (scene.imageBlob?.size && scene.imageStatus === "ready") {
      image = URL.createObjectURL(scene.imageBlob);
      registerUrl(image);
    }
    return {
      id: scene.id,
      image,
      placeholderImage: PERSONAL_PLACEHOLDER,
      caption: scene.caption,
      originalCaption: scene.originalCaption,
      startSec: scene.startSec,
      endSec: scene.endSec,
      imagePrompt: scene.imagePrompt,
      imageStatus: scene.imageStatus,
      ...(scene.imageError ? { imageError: scene.imageError } : {}),
    };
  });

  const firstReadyImage = scenes.find((s) => s.image)?.image ?? PERSONAL_PLACEHOLDER;

  return {
    id: record.id,
    title: record.title,
    storyteller: record.storyteller,
    language: record.language,
    era: record.era,
    durationSec: record.durationSec,
    coverImage: firstReadyImage,
    summary: record.summary,
    tags: record.tags,
    collectionId: "family-memories",
    isFavorite: record.isFavorite,
    isShared: record.isShared,
    isSample: false,
    audioUrl,
    audioMimeType: record.audioMimeType,
    ...(record.captionSegments ? { captionSegments: record.captionSegments } : {}),
    verbatimTranscript: record.verbatimTranscript,
    approvedTranscript: record.approvedTranscript,
    facts: record.facts,
    visualGuide: record.visualGuide,
    createdAt: record.createdAt,
    scenes,
  };
}

export function StorybookProvider({ children }: { children: ReactNode }) {
  const [sampleStories, setSampleStories] = useState<StoryItem[]>(INITIAL_STORIES);
  const [personalStories, setPersonalStories] = useState<StoryItem[]>([]);
  const [settings, setSettings] = useState<StorybookSettings>(DEFAULT_SETTINGS);
  const [draft, setDraft] = useState<RecordedDraft | null>(null);
  const [hydrated, setHydrated] = useState(false);
  const [storiesReady, setStoriesReady] = useState(false);
  const [draftReady, setDraftReady] = useState(false);

  const personalUrlsRef = useRef<string[]>([]);
  const draftUrlRef = useRef<string | null>(null);

  const revokePersonalUrls = useCallback(() => {
    for (const url of personalUrlsRef.current) {
      URL.revokeObjectURL(url);
    }
    personalUrlsRef.current = [];
  }, []);

  const setHydratedPersonalRecords = useCallback(
    (records: PersistedPersonalStory[]) => {
      revokePersonalUrls();
      const nextUrls: string[] = [];
      const hydratedList = records.map((rec) =>
        hydratePersonalStory(rec, (url) => nextUrls.push(url)),
      );
      personalUrlsRef.current = nextUrls;
      setPersonalStories(hydratedList);
    },
    [revokePersonalUrls],
  );

  const applyDraftRecord = useCallback((record: PersistedDraftRecord | null) => {
    if (draftUrlRef.current) {
      URL.revokeObjectURL(draftUrlRef.current);
      draftUrlRef.current = null;
    }
    if (!record) {
      setDraft(null);
      return;
    }
    const audioUrl = URL.createObjectURL(record.audioBlob);
    draftUrlRef.current = audioUrl;
    setDraft({
      ...record,
      audioUrl,
    });
  }, []);

  useEffect(() => {
    let cancelled = false;
    try {
      const rawStories = window.localStorage.getItem(STORAGE_KEYS.stories);
      if (rawStories) {
        const parsed = JSON.parse(rawStories) as StoryItem[];
        if (Array.isArray(parsed)) {
          // Preserve saved favorites/shared state on bundled sample stories
          const byId = new Map(parsed.map((item) => [item.id, item]));
          setSampleStories(
            INITIAL_STORIES.map((base) => {
              const saved = byId.get(base.id);
              return saved
                ? {
                    ...base,
                    isFavorite: Boolean(saved.isFavorite),
                    isShared: Boolean(saved.isShared),
                    isSample: true,
                  }
                : base;
            }),
          );
        }
      }
      const rawSettings = window.localStorage.getItem(STORAGE_KEYS.settings);
      if (rawSettings) {
        const parsed = JSON.parse(rawSettings) as Partial<StorybookSettings>;
        setSettings((prev) => ({ ...prev, ...parsed }));
      }
    } catch {
      // ignore malformed storage
    }
    setHydrated(true);

    void Promise.all([loadPersonalStories(), loadDraftMedia()]).then(([records, savedDraft]) => {
      if (cancelled) return;
      setHydratedPersonalRecords(records);
      applyDraftRecord(savedDraft);
      setStoriesReady(true);
      setDraftReady(true);
    });

    return () => {
      cancelled = true;
      revokePersonalUrls();
      if (draftUrlRef.current) {
        URL.revokeObjectURL(draftUrlRef.current);
        draftUrlRef.current = null;
      }
    };
  }, [applyDraftRecord, revokePersonalUrls, setHydratedPersonalRecords]);

  useEffect(() => {
    if (!hydrated) return;
    try {
      window.localStorage.setItem(STORAGE_KEYS.stories, JSON.stringify(sampleStories));
    } catch {
      // ignore quota errors
    }
  }, [sampleStories, hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    try {
      window.localStorage.setItem(STORAGE_KEYS.settings, JSON.stringify(settings));
    } catch {
      // ignore quota errors
    }
  }, [settings, hydrated]);

  const stories = useMemo(
    () => [...personalStories, ...sampleStories],
    [personalStories, sampleStories],
  );

  const toggleFavorite = useCallback(
    (storyId: string) => {
      const isPersonal = personalStories.some((s) => s.id === storyId);
      if (isPersonal) {
        setPersonalStories((prev) =>
          prev.map((story) => {
            if (story.id !== storyId) return story;
            const nextFav = !story.isFavorite;
            void updatePersonalStoryFavorite(storyId, nextFav).catch(() => {
              setPersonalStories((current) =>
                current.map((item) =>
                  item.id === storyId ? { ...item, isFavorite: !nextFav } : item,
                ),
              );
            });
            return { ...story, isFavorite: nextFav };
          }),
        );
        return;
      }
      setSampleStories((prev) =>
        prev.map((story) =>
          story.id === storyId ? { ...story, isFavorite: !story.isFavorite } : story,
        ),
      );
    },
    [personalStories],
  );

  const removePersonalStory = useCallback(
    async (storyId: string) => {
      // Demo books are bundled assets and cannot be deleted.
      if (!personalStories.some((story) => story.id === storyId)) {
        throw new Error("Only personally saved stories can be deleted.");
      }
      await deletePersonalStory(storyId);
      // Reload and revoke object URLs so deleted recordings and paintings are not kept in memory.
      setHydratedPersonalRecords(await loadPersonalStories());
    },
    [personalStories, setHydratedPersonalRecords],
  );

  const updateSettings = useCallback((patch: Partial<StorybookSettings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
  }, []);

  const saveDraft = useCallback(
    async (next: Omit<PersistedDraftRecord, "id"> | null) => {
      if (!next) {
        await clearDraftMedia();
        applyDraftRecord(null);
        return;
      }
      const saved = await saveDraftMedia(next);
      applyDraftRecord(saved);
    },
    [applyDraftRecord],
  );

  const patchDraft = useCallback(
    async (
      patch: Partial<Omit<PersistedDraftRecord, "id">>,
      allowed: (draft: PersistedDraftRecord) => boolean = () => true,
    ) => {
      const saved = await patchDraftMedia(patch, allowed);
      if (!saved) return false;
      applyDraftRecord(saved);
      return true;
    },
    [applyDraftRecord],
  );

  const patchPersonalStoryScene = useCallback(
    async (
      storyId: string,
      sceneId: string,
      patch: Partial<PersistedSceneRecord>,
      automatic: boolean | number | "unstarted" = false,
    ) => {
      if (!(await updatePersonalStoryScene(storyId, sceneId, patch, automatic))) return false;
      const image =
        patch.imageBlob && patch.imageStatus === "ready"
          ? URL.createObjectURL(patch.imageBlob)
          : undefined;
      if (image) personalUrlsRef.current.push(image);
      // Updating art must not replace the playing audio element's Blob URL.
      setPersonalStories((current) =>
        current.map((story) => {
          if (story.id !== storyId) return story;
          const scenes = story.scenes.map((scene) =>
            scene.id !== sceneId
              ? scene
              : {
                  ...scene,
                  ...(image ? { image } : {}),
                  ...(patch.imageStatus ? { imageStatus: patch.imageStatus } : {}),
                  ...(patch.imageError !== undefined ? { imageError: patch.imageError } : {}),
                },
          );
          return {
            ...story,
            scenes,
            coverImage: scenes.find((scene) => scene.image)?.image ?? story.coverImage,
          };
        }),
      );
      return true;
    },
    [],
  );

  const getStoryById = useCallback((id: string) => stories.find((s) => s.id === id), [stories]);

  const paintQueuedStory = useCallback(
    async (id: string, imageAvailable: boolean) => {
      const claimed = await claimIllustrationBatch(id);
      if (claimed?.illustrationBatchStartedAt === undefined) return;
      const batchStartedAt = claimed.illustrationBatchStartedAt;
      const saved = claimed;
      const claims = new Map<string, number>();
      try {
        await illustrateStorybook(
          saved,
          async (scene, sceneIndex) => {
            const result = await generateSceneImageFn({
              data: {
                storyId: id,
                storyTitle: saved.title,
                visualGuide: saved.visualGuide,
                scenePrompt: scene.imagePrompt,
                sceneCaption: scene.caption.slice(0, 600),
                visualSpec: scene.visualSpec,
                groundedVisuals: saved.groundedVisuals,
                ...(saved.artBible ? { artBible: saved.artBible } : {}),
                ...(saved.characterBible ? { characterBible: saved.characterBible } : {}),
                sceneIndex,
                sceneCount: saved.scenes.length,
              },
            });
            recordIllustrationDiagnostics(id, result.diagnostics);
            return result;
          },
          (sceneId, patch, unstarted) =>
            patchPersonalStoryScene(
              id,
              sceneId,
              patch,
              unstarted ? "unstarted" : (claims.get(sceneId) ?? true),
            ),
          async (sceneId) => {
            const current = await claimAutomaticStoryImage(id, sceneId, batchStartedAt);
            const stamp = current?.scenes.find(
              (scene) => scene.id === sceneId,
            )?.automaticImageStartedAt;
            if (stamp === undefined) return false;
            claims.set(sceneId, stamp);
            return true;
          },
          imageAvailable,
        );
      } finally {
        await finishIllustrationBatch(id, batchStartedAt);
      }
    },
    [patchPersonalStoryScene],
  );

  const startPlanning = useCallback(
    (id: string) =>
      withStoryPreparation(id, async () => {
        let status: Awaited<ReturnType<typeof getAiStatusFn>> | undefined;
        const saved = await finishApprovedStorybook(id, {
          claim: claimStoryPlanning,
          complete: completeStoryPlanning,
          plan: async (story) => {
            status = await withinDeadline(getAiStatusFn(), 5_000);
            if (!status.configured)
              return {
                ok: false,
                code: "AI_NOT_CONFIGURED",
                planningFailure: "not-configured",
                message: "Scene planning is not configured.",
              };
            storyEvent("planning_started", id, Date.now(), "DISPATCHED", true, true);
            return generateStoryScenesFn({
              data: {
                approvedTranscript: story.approvedTranscript,
                verbatimTranscript: story.verbatimTranscript,
                summary: story.summary,
                facts: story.facts,
                segments: story.planningSegments ?? [],
                durationSec: story.durationSec,
                detectedLanguage: story.language,
                storyteller: story.storyteller,
              },
            });
          },
          onPlanning: (report) => {
            if (status?.illustrationDebug) recordPlanningDiagnostic(id, report);
          },
        });
        if (!saved) return;
        setPersonalStories((current) =>
          current.map((item) =>
            item.id !== id
              ? item
              : {
                  ...item,
                  title: saved.title,
                  visualGuide: saved.visualGuide,
                  tags: saved.tags,
                  scenes: saved.scenes.map((scene) => ({
                    ...scene,
                    image: item.scenes.find((old) => old.id === scene.id)?.image ?? "",
                  })),
                },
          ),
        );
        // Configuration lookup is not a paid request. If it failed during
        // planning, try once more before ruling out the independent image service.
        status ??= await withinDeadline(getAiStatusFn(), 5_000).catch(() => undefined);
        if (status) await paintQueuedStory(id, Boolean(status.imageConfigured));
      }),
    [paintQueuedStory],
  );

  useEffect(() => {
    if (!storiesReady) return;
    void loadPersonalStories().then((records) => {
      for (const record of records) {
        if (record.planning === "pending") void startPlanning(record.id).catch(() => {});
        else if (record.illustrationState === "queued")
          void withStoryPreparation(record.id, async () => {
            const status = await withinDeadline(getAiStatusFn(), 5_000);
            await paintQueuedStory(record.id, Boolean(status.imageConfigured));
          }).catch(() => {});
      }
    });
  }, [paintQueuedStory, startPlanning, storiesReady]);

  const persistPersonalStory = useCallback(
    async (record: PersistedPersonalStory) => {
      const story =
        record.planning === "pending" ? await savePersonalStoryIfAbsent(record) : record;
      if (record.planning !== "pending") await savePersonalStory(story);
      const storyItem = hydratePersonalStory(story, (url) => personalUrlsRef.current.push(url));
      setPersonalStories((current) => [
        storyItem,
        ...current.filter((entry) => entry.id !== story.id),
      ]);
      if (story.planning === "pending") void startPlanning(story.id).catch(() => {});
    },
    [startPlanning],
  );

  return (
    <StorybookContext.Provider
      value={{
        stories,
        storiesReady,
        settings,
        draft,
        draftReady,
        toggleFavorite,
        removePersonalStory,
        updateSettings,
        saveDraft,
        patchDraft,
        persistPersonalStory,
        patchPersonalStoryScene,
        getStoryById,
      }}
    >
      {children}
    </StorybookContext.Provider>
  );
}

export function useStorybook() {
  const ctx = useContext(StorybookContext);
  if (!ctx) throw new Error("useStorybook must be used inside StorybookProvider");
  return ctx;
}
