import { useEffect, useState, useSyncExternalStore } from "react";
import { loadPersonalStoryById, type PersistedSceneRecord } from "@/lib/media-db";
import { isIllustratingStory } from "@/lib/storybook-pipeline";
import { getAiStatusFn } from "@/lib/gemini.functions";
import {
  formatIllustrationDiagnostics,
  getEmptyIllustrationDiagnostics,
  getIllustrationDiagnostics,
  getPlanningDiagnostic,
  subscribeToIllustrationDiagnostics,
} from "@/lib/illustration-diagnostics";

export function IllustrationDiagnosticsPanel({ storyId }: { storyId: string }) {
  const [enabled, setEnabled] = useState(false);
  const [copyStatus, setCopyStatus] = useState("");
  const [savedScenes, setSavedScenes] = useState<PersistedSceneRecord[]>([]);
  const reports = useSyncExternalStore(
    subscribeToIllustrationDiagnostics,
    () => getIllustrationDiagnostics(storyId),
    getEmptyIllustrationDiagnostics,
  );
  const planning = useSyncExternalStore(
    subscribeToIllustrationDiagnostics,
    () => getPlanningDiagnostic(storyId),
    () => undefined,
  );
  useEffect(() => {
    let cancelled = false;
    void getAiStatusFn()
      .then((status) => {
        if (!cancelled) setEnabled(status.illustrationDebug === true);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    async function load() {
      const active = isIllustratingStory(storyId);
      const story = await loadPersonalStoryById(storyId);
      if (cancelled) return;
      setSavedScenes(story?.scenes ?? []);
      if (active) timer = setTimeout(() => void load(), 1000);
    }
    void load();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [enabled, reports, storyId]);
  if (!enabled) return null;

  const text = formatIllustrationDiagnostics(reports, planning, savedScenes);
  return (
    <section aria-label="Illustration diagnostics" className="mt-3 space-y-2 text-left">
      <h3 className="font-medium">Illustration diagnostics</h3>
      <p>
        Prompt details are captured in this tab and may include private story details. Page outcomes
        are read from saved progress.
      </p>
      <button
        type="button"
        className="rounded border border-current px-2 py-1"
        onClick={() => {
          if (!navigator.clipboard) {
            setCopyStatus("Clipboard unavailable. Select and copy the report below.");
            return;
          }
          void navigator.clipboard.writeText(text).then(
            () => setCopyStatus("Diagnostics copied."),
            () => setCopyStatus("Clipboard unavailable. Select and copy the report below."),
          );
        }}
      >
        Copy diagnostics
      </button>
      {copyStatus && <p role="status">{copyStatus}</p>}
      <pre
        tabIndex={0}
        className="max-h-96 overflow-auto whitespace-pre-wrap break-words rounded bg-parchment p-2"
      >
        {text}
      </pre>
    </section>
  );
}
