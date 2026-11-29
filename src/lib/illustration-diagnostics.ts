import type { SceneVisualSpec } from "./gemini-types";

export interface IllustrationDiagnostics {
  sceneIndex: number;
  provider: string;
  steps: number | null;
  visionEnabled: boolean;
  specification: Omit<SceneVisualSpec, "sourceQuote" | "objectQuotes"> | null;
  castGuide: string;
  visibleCast: string;
  action: string;
  objects: string[];
  setting: string;
  framing: string;
  prompts: { kind: "initial" | "repair"; text: string }[];
  reviews: { result: string; reason: string }[];
  repair: { attempted: boolean; reason: string };
  outcome?: string;
}

export function redactIllustrationDiagnostics(
  report: IllustrationDiagnostics,
  secrets: (string | null | undefined)[],
): IllustrationDiagnostics {
  const redact = (value: string) => {
    for (const secret of secrets) {
      if (secret) value = value.split(secret).join("[redacted]");
    }
    return value
      .replace(/data:audio\/[^;,\s]+;base64,[A-Za-z0-9+/=]+/gi, "[redacted audio]")
      .replace(/\bBearer\s+[A-Za-z0-9._~+/-]+=*/gi, "Bearer [redacted]")
      .replace(/\b(?:AIza[\w-]{35}|sk-[\w-]{16,}|gh[pousr]_[\w]{20,})\b/g, "[redacted]");
  };
  return JSON.parse(
    JSON.stringify(report, (_name, value: unknown) =>
      typeof value === "string" ? redact(value) : value,
    ),
  ) as IllustrationDiagnostics;
}

const reports = new Map<string, Map<number, IllustrationDiagnostics>>();
const listeners = new Set<() => void>();
const empty: readonly IllustrationDiagnostics[] = [];
const snapshots = new Map<string, readonly IllustrationDiagnostics[]>();

// Only the browser tab that made the request receives this report. It is never persisted.
export function recordIllustrationDiagnostics(id: string, report?: IllustrationDiagnostics) {
  if (!report || typeof window === "undefined") return;
  const scenes = reports.get(id) ?? new Map<number, IllustrationDiagnostics>();
  scenes.set(report.sceneIndex, report);
  reports.set(id, scenes);
  snapshots.set(
    id,
    [...scenes.values()].sort((a, b) => a.sceneIndex - b.sceneIndex),
  );
  if (reports.size > 8) {
    const oldest = reports.keys().next().value;
    if (oldest) {
      reports.delete(oldest);
      snapshots.delete(oldest);
    }
  }
  listeners.forEach((listener) => listener());
}

export function subscribeToIllustrationDiagnostics(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getIllustrationDiagnostics(id: string) {
  return snapshots.get(id) ?? empty;
}

export function getEmptyIllustrationDiagnostics() {
  return empty;
}

export function formatIllustrationDiagnostics(reports: readonly IllustrationDiagnostics[]) {
  return JSON.stringify(
    {
      scenes: Array.from(
        { length: 4 },
        (_, sceneIndex) =>
          reports.find((report) => report.sceneIndex === sceneIndex) ?? {
            sceneIndex,
            outcome: "No request captured in this tab",
          },
      ),
    },
    null,
    2,
  );
}
