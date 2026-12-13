import type { PersistedSceneRecord } from "./media-db";
import type { PlanningDiagnostic, SceneVisualSpec } from "./gemini-types";

export interface IllustrationDiagnostics {
  sceneIndex: number;
  provider: string;
  steps: number | null;
  visionEnabled: boolean;
  specification: Omit<SceneVisualSpec, "sourceQuote" | "objectQuotes"> | null;
  castGuide: string;
  artDirection?: string;
  sceneSource?: string;
  continuityIncluded?: boolean;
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

const planningReports = new Map<string, PlanningDiagnostic>();

export function recordPlanningDiagnostic(id: string, report: PlanningDiagnostic) {
  if (typeof window === "undefined") return;
  planningReports.delete(id);
  planningReports.set(id, report);
  const oldest = planningReports.keys().next().value;
  if (planningReports.size > 8 && oldest) planningReports.delete(oldest);
  listeners.forEach((listener) => listener());
}

export function getPlanningDiagnostic(id: string) {
  return planningReports.get(id);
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

export function formatIllustrationDiagnostics(
  reports: readonly IllustrationDiagnostics[],
  planning?: PlanningDiagnostic,
  savedScenes: readonly PersistedSceneRecord[] = [],
) {
  const explanations = {
    "not-configured": "Scene planning was unavailable or disabled.",
    "client-deadline": "The storybook deadline elapsed before the scene plan arrived.",
    transport: "The scene-planning server call failed.",
    "provider-timeout": "Gemini did not finish planning within its request budget.",
    "provider-error": "Gemini failed to return a usable planning response.",
    "provider-quota": "The provider reported exhausted planning quota.",
    "request-rejected": "Gemini rejected the request (HTTP 400). Check model and schema support.",
    "malformed-json": "The model returned empty or invalid JSON.",
    "payload-shape": "The JSON did not match the scene plan payload schema.",
    grounding: "One or more scene specifications failed transcript or English visual checks.",
  };
  return JSON.stringify(
    {
      planning:
        planning?.outcome === "fallback"
          ? { ...planning, explanation: explanations[planning.category] }
          : (planning ?? { outcome: "No planning request captured in this tab" }),
      scenes: Array.from(
        {
          length:
            savedScenes.length || Math.max(0, ...reports.map((report) => report.sceneIndex + 1)),
        },
        (_, sceneIndex) => {
          const saved = savedScenes[sceneIndex];
          return {
            ...(reports.find((report) => report.sceneIndex === sceneIndex) ?? {
              sceneIndex,
              outcome: "No request captured in this tab",
            }),
            ...(saved ? { savedStatus: saved.imageStatus } : {}),
            ...(saved?.imageAttempt ? { automaticAttempt: saved.imageAttempt } : {}),
          };
        },
      ),
    },
    null,
    2,
  );
}
