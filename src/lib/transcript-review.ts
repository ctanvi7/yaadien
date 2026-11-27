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
