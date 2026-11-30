// Keep event fields limited to generated identifiers and operational metadata.
export function storyEvent(
  event: string,
  id: string,
  started: number,
  outcome: string,
  dispatched: boolean,
  canProceed: boolean,
  page?: number,
) {
  console.info("[yaadein:story]", {
    event,
    job: /^memory-[0-9A-Za-z-]{1,80}$/.test(id) ? id : "unlinked",
    timestamp: new Date().toISOString(),
    elapsedMs: Date.now() - started,
    outcome,
    dispatched,
    canProceed,
    ...(page === undefined ? {} : { page }),
  });
}

export function storyJobId(recordedAt: string) {
  return `memory-${recordedAt.replace(/[^a-zA-Z0-9-]/g, "")}`;
}
