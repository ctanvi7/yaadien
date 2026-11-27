import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { INITIAL_STORIES, type StoryItem } from "./story-data";

export interface RecordedDraft {
  durationSec: number;
  detectedLanguage: string;
  audioUrl: string | null;
  summary: string;
  corrected: boolean;
  recordedAt: string;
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
  selectedInputLanguage: "Auto Detect",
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
  settings: StorybookSettings;
  draft: RecordedDraft | null;
  toggleFavorite: (storyId: string) => void;
  updateSettings: (patch: Partial<StorybookSettings>) => void;
  saveDraft: (draft: RecordedDraft | null) => void;
  applyDraftCorrection: (updatedSummary: string) => void;
  getStoryById: (id: string) => StoryItem | undefined;
}

const StorybookContext = createContext<StorybookContextValue | null>(null);

export function StorybookProvider({ children }: { children: ReactNode }) {
  const [stories, setStories] = useState<StoryItem[]>(INITIAL_STORIES);
  const [settings, setSettings] = useState<StorybookSettings>(DEFAULT_SETTINGS);
  const [draft, setDraft] = useState<RecordedDraft | null>(null);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    try {
      const rawStories = window.localStorage.getItem(STORAGE_KEYS.stories);
      if (rawStories) {
        const parsed = JSON.parse(rawStories) as StoryItem[];
        if (Array.isArray(parsed)) setStories(parsed);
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
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    try {
      window.localStorage.setItem(STORAGE_KEYS.stories, JSON.stringify(stories));
    } catch {
      // ignore quota errors
    }
  }, [stories, hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    try {
      window.localStorage.setItem(STORAGE_KEYS.settings, JSON.stringify(settings));
    } catch {
      // ignore quota errors
    }
  }, [settings, hydrated]);

  const toggleFavorite = (storyId: string) => {
    setStories((prev) =>
      prev.map((story) =>
        story.id === storyId ? { ...story, isFavorite: !story.isFavorite } : story,
      ),
    );
  };

  const updateSettings = (patch: Partial<StorybookSettings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
  };

  const saveDraft = (next: RecordedDraft | null) => {
    setDraft(next);
  };

  const applyDraftCorrection = (updatedSummary: string) => {
    setDraft((prev) =>
      prev
        ? { ...prev, summary: updatedSummary, corrected: true }
        : {
            durationSec: 46,
            detectedLanguage: "Kannada",
            audioUrl: null,
            summary: updatedSummary,
            corrected: true,
            recordedAt: new Date().toISOString(),
          },
    );
  };

  const getStoryById = (id: string) => stories.find((s) => s.id === id);

  return (
    <StorybookContext.Provider
      value={{
        stories,
        settings,
        draft,
        toggleFavorite,
        updateSettings,
        saveDraft,
        applyDraftCorrection,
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