import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { Check, CheckCircle2, Mic, Sparkles, Volume2 } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { StorybookShell } from "@/components/StorybookChrome";
import { speakGentleLine, stopSpeaking } from "@/lib/audio-engine";
import { useStorybook } from "@/lib/storybook-store";

const PROCESSING_STEPS = [
  "Understanding your story",
  "Creating scenes",
  "Adding beautiful illustrations",
];

export const Route = createFileRoute("/processing")({
  head: () => ({
    meta: [
      { title: "Turning Your Memory Into a Story — Yaadein" },
      {
        name: "description",
        content: "Gentle spoken verification and watercolor storybook creation.",
      },
      { property: "og:title", content: "Turning Your Memory Into a Story — Yaadein" },
      {
        property: "og:description",
        content: "Gentle spoken verification and watercolor storybook creation.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: ProcessingScreen,
});

function ProcessingScreen() {
  const navigate = useNavigate();
  const { draft, applyDraftCorrection } = useStorybook();

  const [completedSteps, setCompletedSteps] = useState(1);
  const [showVerification, setShowVerification] = useState(false);
  const [isSpeakingSummary, setIsSpeakingSummary] = useState(false);

  const summaryText =
    draft?.summary ??
    "Ajji remembers making paper boats with her cousin during the July monsoons and racing them past the village tiled houses.";

  useEffect(() => {
    const t1 = window.setTimeout(() => setCompletedSteps(2), 900);
    const t2 = window.setTimeout(() => setCompletedSteps(3), 1800);
    const t3 = window.setTimeout(() => setShowVerification(true), 2400);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.clearTimeout(t3);
      stopSpeaking();
    };
  }, []);

  const handleReadAloud = () => {
    setIsSpeakingSummary(true);
    speakGentleLine(
      `${summaryText} Have I understood your memory correctly?`,
      () => setIsSpeakingSummary(false),
    );
  };

  const handleCorrection = () => {
    const updated =
      "Ajji remembers making paper boats with her brother during the July monsoons and racing them past the village tiled houses.";
    applyDraftCorrection(updated);
    toast.success("Updated detail to your brother. Original voice recording kept untouched.");
    setIsSpeakingSummary(true);
    speakGentleLine(
      "Thank you, Ajji. I have updated that to your brother. Have I understood your memory correctly now?",
      () => setIsSpeakingSummary(false),
    );
  };

  const handleConfirm = () => {
    stopSpeaking();
    void navigate({ to: "/stories/$storyId/play", params: { storyId: "paper-boats" } });
  };

  const progressPct = completedSteps === 1 ? 38 : completedSteps === 2 ? 72 : 100;

  return (
    <StorybookShell className="px-6 pt-8 pb-8">
      <main className="flex flex-1 flex-col items-center justify-between text-center">
        {/* Title */}
        <div className="mt-2">
          <h1 className="font-serif text-[29px] leading-snug font-semibold text-ink">
            Turning your memory
            <br />
            into a story...
            <Sparkles className="ml-1.5 inline h-5 w-5 text-mustard" />
          </h1>
        </div>

        {/* Whimsical watercolor open storybook & cottage artwork */}
        <motion.div
          animate={{ y: [0, -4, 0] }}
          transition={{ duration: 4.5, repeat: Infinity, ease: "easeInOut" }}
          className="relative my-3 w-full max-w-[310px] overflow-hidden rounded-3xl"
        >
          <img
            src="/illustrations/storybook-cottage.png"
            alt="Open watercolor storybook with a glowing village cottage and sparrow"
            className="h-56 w-full object-cover mix-blend-multiply [mask-image:radial-gradient(ellipse_at_center,black_62%,transparent_96%)]"
          />
        </motion.div>

        {/* Checklist & progress bar */}
        <div className="w-full max-w-[300px] space-y-2.5 text-left">
          {PROCESSING_STEPS.map((label, idx) => {
            const done = idx < completedSteps;
            return (
              <div key={label} className="flex items-center gap-3 text-sm text-ink">
                <span
                  className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full transition-colors ${
                    done ? "bg-sage text-primary-foreground" : "border border-border bg-parchment"
                  }`}
                >
                  {done && <Check className="h-3.5 w-3.5 stroke-[2.5]" />}
                </span>
                <span className={done ? "font-medium text-ink" : "text-muted-foreground"}>
                  {label}
                </span>
              </div>
            );
          })}

          <div className="pt-2">
            <div className="h-2.5 w-full overflow-hidden rounded-full bg-parchment-deep">
              <motion.div
                initial={{ width: "20%" }}
                animate={{ width: `${progressPct}%` }}
                transition={{ duration: 0.7, ease: "easeOut" }}
                className="h-full rounded-full bg-sage"
              />
            </div>
          </div>
        </div>

        {/* Interactive Spoken Verification Dialogue */}
        <AnimatePresence>
          {showVerification && (
            <motion.section
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.45 }}
              aria-label="Spoken verification"
              className="storybook-card mt-5 w-full rounded-2xl p-4 text-left"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold tracking-wider uppercase text-forest">
                  Spoken Verification
                </span>
                <button
                  type="button"
                  onClick={handleReadAloud}
                  className="inline-flex items-center gap-1 rounded-full bg-parchment-deep px-2.5 py-1 text-xs font-medium text-forest"
                >
                  <Volume2 className="h-3.5 w-3.5" />
                  <span>{isSpeakingSummary ? "Reading..." : "Read Aloud"}</span>
                </button>
              </div>

              <p className="mt-2 font-serif text-base leading-relaxed text-ink">
                “{summaryText}”
              </p>
              <p className="mt-1.5 text-xs font-medium text-forest">
                Have I understood your memory correctly?
              </p>

              <div className="mt-3 flex flex-col gap-2">
                <button
                  type="button"
                  onClick={handleConfirm}
                  className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-full bg-sage px-4 text-sm font-medium text-primary-foreground transition-colors hover:bg-forest"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  <span>Yes, that’s right</span>
                </button>

                {!draft?.corrected && (
                  <button
                    type="button"
                    onClick={handleCorrection}
                    className="min-h-[42px] w-full rounded-full border border-border bg-parchment px-4 text-xs font-medium text-ink transition-colors hover:bg-parchment-deep"
                  >
                    No, it was my brother, not my cousin
                  </button>
                )}

                <Link
                  to="/record"
                  className="inline-flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-full text-xs font-medium text-muted-foreground hover:text-forest"
                >
                  <Mic className="h-3.5 w-3.5" />
                  <span>Let me tell that part again</span>
                </Link>
              </div>

              <p className="mt-2 text-center text-[11px] text-muted-foreground">
                Your original audio recording stays untouched as the family heirloom.
              </p>
            </motion.section>
          )}
        </AnimatePresence>
      </main>
    </StorybookShell>
  );
}