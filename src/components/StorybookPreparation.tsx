import { Link, useNavigate } from "@tanstack/react-router";
import { BookOpen, Check, Paintbrush } from "lucide-react";
import { useEffect, useState } from "react";
import { loadPersonalStoryById, type PersistedPersonalStory } from "@/lib/media-db";
import { getStoryPreparation, isPreparingStory } from "@/lib/storybook-pipeline";
import { useStorybook } from "@/lib/storybook-store";
import { StorybookShell } from "./StorybookChrome";

const EARLY_OPEN_MS = 20_000;

export function StorybookPreparation({ storyId }: { storyId: string }) {
  const navigate = useNavigate();
  const { storiesReady } = useStorybook();
  const [allowEarly, setAllowEarly] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [snapshot, setSnapshot] = useState<{
    story: PersistedPersonalStory;
    progress: ReturnType<typeof getStoryPreparation>;
  } | null>(null);
  const [missing, setMissing] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setAllowEarly(true), EARLY_OPEN_MS);
    return () => clearTimeout(timer);
  }, [storyId]);

  useEffect(() => {
    if (!storiesReady) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    // Give hydration a chance to pick up a queued job after a full reload.
    const queuedUntil = Date.now() + 2_000;
    async function refresh() {
      const story = await loadPersonalStoryById(storyId);
      if (cancelled) return;
      if (!story) {
        setMissing(true);
        return;
      }
      const active =
        isPreparingStory(storyId) ||
        ((story.planning === "pending" || story.illustrationState === "queued") &&
          Date.now() < queuedUntil);
      const progress = getStoryPreparation(story, active);
      if (progress.state === "complete") {
        setSnapshot({ story, progress });
        void navigate({ to: "/stories/$storyId/play", params: { storyId }, replace: true }).catch(
          () => {},
        );
        return;
      }
      setSnapshot({ story, progress });
      if (active) timer = setTimeout(() => void refresh(), 750);
    }
    void refresh();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [navigate, storiesReady, storyId]);

  const state = snapshot?.progress.state ?? "planning";
  const planning = state === "planning" && !missing;
  const paintingPage = snapshot?.story.scenes.findIndex(
    (scene) => scene.imageStatus === "generating",
  );
  const stopped = state === "partial" || state === "failed";
  const pageFailed = snapshot?.story.scenes.some((scene) => scene.imageStatus === "failed");
  const planningFailed = snapshot?.story.planning === "failed";
  const showChoice = stopped || pageFailed || planningFailed || (allowEarly && !dismissed);
  const showOpen = snapshot && (showChoice || state === "complete" || dismissed);
  return (
    <StorybookShell className="px-6 pt-12 pb-8">
      <main className="mx-auto flex w-full max-w-sm flex-1 flex-col items-center justify-center gap-6 text-center">
        <div className="rounded-full bg-forest/10 p-5 text-forest">
          <Paintbrush
            aria-hidden="true"
            className={`h-8 w-8 ${!stopped && !missing && state !== "complete" ? "motion-safe:animate-pulse" : ""}`}
          />
        </div>
        <div role="status" aria-live="polite">
          <h1 className="font-serif text-3xl font-semibold text-ink">
            {state === "complete"
              ? "Your storybook is ready"
              : planning
                ? "Understanding your memory"
                : stopped
                  ? "Your voice story is ready"
                  : "Painting your storybook…"}
          </h1>
          <p className="mt-2 text-sm text-ink/80">
            {missing
              ? "We couldn’t load this story here."
              : stopped || planningFailed || pageFailed
                ? "Your story and original voice are safely saved. Some paintings couldn’t be completed."
                : state === "planning"
                  ? "Finding the people, places, and moments that matter."
                  : `${snapshot?.progress.ready ?? 0} of ${snapshot?.story.scenes.length ?? 0} watercolor pages saved.`}
          </p>
          {state === "illustrating" && planningFailed && !pageFailed && (
            <p className="mt-1 text-sm text-ink/80">
              Preparing your storybook using your saved words.
            </p>
          )}
          {state === "illustrating" && !pageFailed && !planningFailed && (
            <p className="mt-1 text-sm text-ink/80">
              {paintingPage !== undefined && paintingPage >= 0
                ? `Painting page ${paintingPage + 1}.`
                : "Bringing your moments to life in watercolor."}
            </p>
          )}

          {snapshot && (stopped || planningFailed || pageFailed) && (
            <p className="mt-2 text-sm text-ink/80">
              {snapshot.progress.ready} of {snapshot.story.scenes.length} watercolor pages saved.
            </p>
          )}
        </div>
        {!missing && !planning && (
          <ol aria-label="Watercolor page progress" className="grid w-full grid-cols-4 gap-2">
            {snapshot?.story.scenes.map((scene, index) => {
              const ready = scene?.imageStatus === "ready" && Boolean(scene.imageBlob?.size);
              const label = ready
                ? "Ready"
                : scene?.imageStatus === "failed" || stopped
                  ? "Unfinished"
                  : scene?.imageStatus === "generating"
                    ? "Painting"
                    : "Waiting";
              return (
                <li
                  key={index}
                  className="rounded-xl border border-forest/15 bg-parchment px-1 py-3 text-forest"
                >
                  {ready ? (
                    <Check aria-hidden="true" className="mx-auto h-5 w-5" />
                  ) : (
                    <BookOpen aria-hidden="true" className="mx-auto h-5 w-5 opacity-60" />
                  )}
                  <span className="mt-1 block font-serif text-sm">Page {index + 1}</span>
                  <span className="block text-[10px]">{label}</span>
                </li>
              );
            })}
          </ol>
        )}
        {showChoice && !stopped && !planningFailed && !pageFailed && !missing && (
          <p className="text-sm text-ink/80">
            Your story and voice are safe. The illustrations are taking a little longer.
          </p>
        )}
        {showOpen && (
          <div className="flex flex-wrap items-center justify-center gap-3">
            <Link
              to="/stories/$storyId/play"
              params={{ storyId }}
              replace
              className="rounded-full bg-forest px-5 py-3 text-sm font-semibold text-primary-foreground"
            >
              Open storybook now
            </Link>
            {!stopped && !dismissed && state !== "complete" && (
              <button
                type="button"
                onClick={() => setDismissed(true)}
                className="text-sm text-forest underline"
              >
                Keep waiting
              </button>
            )}
          </div>
        )}
        <Link to="/stories" className="text-xs text-forest underline">
          My Stories
        </Link>
      </main>
    </StorybookShell>
  );
}
