import type { PersistedDraftRecord } from "./media-db";

export const MAX_TRANSCRIPT_LENGTH = 20_000;

export function prepareTranscriptReview(value: string) {
  const transcript = value.trim();
  if (!transcript || transcript.length > MAX_TRANSCRIPT_LENGTH) return null;
  return {
    verbatimTranscript: transcript,
    approvedTranscript: transcript,
    summary: transcript.length > 350 ? `${transcript.slice(0, 349)}…` : transcript,
    facts: [],
    clarifier: null,
    segments: [],
    corrected: false,
  };
}

export function canStartTranscription(
  draft: PersistedDraftRecord,
  recordedAt: string,
  retry: boolean,
  resumeInterrupted = false,
) {
  return (
    draft.recordedAt === recordedAt &&
    !draft.verbatimTranscript &&
    (!draft.transcriptionState ||
      (retry &&
        (draft.transcriptionState === "settled" ||
          (resumeInterrupted && draft.transcriptionState === "started"))))
  );
}

export function canSaveAutomaticTranscript(draft: PersistedDraftRecord, recordedAt: string) {
  return (
    draft.recordedAt === recordedAt &&
    draft.transcriptionState === "started" &&
    !draft.verbatimTranscript
  );
}
