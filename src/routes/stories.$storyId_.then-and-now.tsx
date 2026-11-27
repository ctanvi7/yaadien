import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowRight, CheckCircle2, ChevronLeft, Heart, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import { toast } from "sonner";
import { BotanicalCornerFlourish, StorybookShell } from "@/components/StorybookChrome";
import { useStorybook } from "@/lib/storybook-store";

const PAPER_BOAT_STEPS = [
  "Take a rectangular sheet of newspaper or craft paper and fold it in half lengthwise.",
  "Fold the top two corners down to meet at the center crease, forming a neat triangle.",
  "Fold the bottom flaps upward on both sides, then gently open the bottom into a diamond.",
  "Pull the two top corners outward to reveal your paper boat — ready for the first monsoon puddle!",
];

export const Route = createFileRoute("/stories/$storyId_/then-and-now")({
  head: () => ({
    meta: [
      { title: "Then & Now — Yaadein" },
      {
        name: "description",
        content: "Some memories are better when lived twice — relive family moments together.",
      },
      { property: "og:title", content: "Then & Now — Yaadein" },
      {
        property: "og:description",
        content: "Some memories are better when lived twice — relive family moments together.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: ThenAndNowScreen,
});

function ThenAndNowScreen() {
  const { storyId } = Route.useParams();
  const { getStoryById, storiesReady } = useStorybook();
  const story = getStoryById(storyId);
  const [activityOpen, setActivityOpen] = useState(false);
  const [completedStep, setCompletedStep] = useState<number>(-1);

  if (!story) {
    return (
      <StorybookShell className="items-center justify-center gap-4 p-6 text-center">
        <p role="status">
          {storiesReady ? "This story is unavailable on this device." : "Opening your story…"}
        </p>
        <Link to="/stories" className="text-forest underline">
          Back to My Stories
        </Link>
      </StorybookShell>
    );
  }

  if (story.isSample === false) {
    return (
      <StorybookShell className="items-center justify-center gap-4 p-6 text-center">
        <p>Then &amp; Now is available for sample stories.</p>
        <Link to="/stories/$storyId" params={{ storyId }} className="text-forest underline">
          Back to story
        </Link>
      </StorybookShell>
    );
  }

  const thenImg = story.thenImage ?? "/illustrations/paper-boats-rain.png";
  const nowImg = story.nowImage ?? "/illustrations/then-now-together.png";

  return (
    <StorybookShell className="overflow-hidden">
      <BotanicalCornerFlourish position="top-left" className="opacity-70" />
      <BotanicalCornerFlourish position="top-right" className="opacity-70" />

      <header className="relative z-10 flex items-center justify-between px-4 pt-4">
        <Link
          to="/stories/$storyId"
          params={{ storyId: story.id }}
          aria-label="Back to story"
          className="flex h-10 w-10 items-center justify-center rounded-full text-forest hover:bg-parchment-deep"
        >
          <ChevronLeft className="h-6 w-6" />
        </Link>
        <span className="text-xs font-medium tracking-wider uppercase text-muted-foreground">
          {story.title}
        </span>
        <span className="w-10" aria-hidden="true" />
      </header>

      <main className="relative z-10 flex flex-1 flex-col items-center justify-between px-5 pt-2 pb-8 text-center">
        <div>
          <h1 className="font-serif text-[34px] leading-tight font-semibold text-ink">
            Then & Now
          </h1>
          <p className="mt-1.5 font-serif text-lg italic text-muted-foreground">
            Some memories are better
            <br />
            when lived twice.
            <Heart className="ml-1.5 inline h-4 w-4 fill-mustard text-mustard" />
          </p>
        </div>

        {/* Split Comparison Watercolor Cards */}
        <div className="my-5 grid w-full grid-cols-2 gap-3">
          <motion.figure
            initial={{ opacity: 0, x: -10 }}
            animate={{ opacity: 1, x: 0 }}
            className="relative overflow-hidden rounded-2xl border border-border/70 shadow-md"
          >
            <div className="aspect-[3/4.3] w-full">
              <img
                src={thenImg}
                alt="Then — childhood memory in the rain"
                className="h-full w-full object-cover"
              />
            </div>
            <figcaption className="absolute top-2.5 left-2.5 rounded-full bg-ink/55 px-3 py-0.5 font-serif text-sm text-parchment backdrop-blur-xs">
              Then
            </figcaption>
          </motion.figure>

          <motion.figure
            initial={{ opacity: 0, x: 10 }}
            animate={{ opacity: 1, x: 0 }}
            className="relative overflow-hidden rounded-2xl border border-border/70 shadow-md"
          >
            <div className="aspect-[3/4.3] w-full">
              <img
                src={nowImg}
                alt="Now — grandmother and granddaughter folding paper boats together"
                className="h-full w-full object-cover"
              />
            </div>
            <figcaption className="absolute right-2.5 bottom-2.5 rounded-full bg-ink/55 px-3 py-0.5 font-serif text-sm text-parchment backdrop-blur-xs">
              Now
            </figcaption>
          </motion.figure>
        </div>

        {/* Bottom CTA */}
        <div className="w-full space-y-3">
          <p className="font-serif text-xl font-medium text-ink">
            {story.activityPrompt ?? "Let's make paper boats together!"}
          </p>
          <button
            type="button"
            onClick={() => setActivityOpen(true)}
            className="inline-flex min-h-[52px] w-full max-w-[260px] items-center justify-center gap-2 rounded-full bg-sage px-7 text-base font-medium text-primary-foreground shadow-sm transition-colors hover:bg-forest"
          >
            <span>Start Activity</span>
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>
      </main>

      {/* Interactive Folding Activity Guide Sheet */}
      <AnimatePresence>
        {activityOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-end justify-center bg-ink/45 p-4 backdrop-blur-xs sm:items-center"
          >
            <motion.div
              initial={{ y: 24, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: 24, opacity: 0 }}
              className="paper-surface w-full max-w-[390px] rounded-3xl border border-border p-5 shadow-2xl"
            >
              <div className="flex items-center justify-between">
                <h2 className="font-serif text-2xl font-semibold text-ink">
                  Paper Boat Folding Guide
                </h2>
                <button
                  type="button"
                  onClick={() => setActivityOpen(false)}
                  aria-label="Close activity guide"
                  className="rounded-full p-1.5 text-muted-foreground hover:bg-parchment-deep"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              <p className="mt-1 text-xs text-muted-foreground">
                Tap each step as you and Ajji fold together.
              </p>
              <ol className="mt-4 space-y-2.5">
                {PAPER_BOAT_STEPS.map((step, idx) => {
                  const done = idx <= completedStep;
                  return (
                    <li key={step}>
                      <button
                        type="button"
                        onClick={() => setCompletedStep(idx)}
                        className={`flex w-full items-start gap-2.5 rounded-xl border p-3 text-left text-xs transition-colors ${
                          done
                            ? "border-sage bg-sage/15 text-ink"
                            : "border-border/80 bg-card/70 text-ink"
                        }`}
                      >
                        <CheckCircle2
                          className={`mt-0.5 h-4 w-4 shrink-0 ${
                            done ? "text-forest" : "text-muted-foreground"
                          }`}
                        />
                        <span>{step}</span>
                      </button>
                    </li>
                  );
                })}
              </ol>
              <button
                type="button"
                onClick={() => {
                  setActivityOpen(false);
                  toast.success("Memory moment saved! Ready to record a new story together.");
                }}
                className="mt-4 min-h-[46px] w-full rounded-full bg-sage text-sm font-medium text-primary-foreground hover:bg-forest"
              >
                We Made Our Boats!
              </button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </StorybookShell>
  );
}
