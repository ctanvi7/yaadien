import { useEffect, useState, useSyncExternalStore } from "react";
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
  if (!enabled) return null;

  const text = formatIllustrationDiagnostics(reports, planning);
  return (
    <section aria-label="Illustration diagnostics" className="mt-3 space-y-2 text-left">
      <h3 className="font-medium">Illustration diagnostics</h3>
      <p>Captured in this tab only. Prompts may contain private story details.</p>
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
