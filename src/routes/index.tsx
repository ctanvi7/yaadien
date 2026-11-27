import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowRight, Globe, HeartHandshake } from "lucide-react";
import { motion } from "motion/react";
import { BotanicalLeafSprig, StorybookShell } from "@/components/StorybookChrome";
import { useStorybook } from "@/lib/storybook-store";

const WELCOME_LANGUAGES = ["Auto Detect", "Kannada", "Hindi", "English"] as const;

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Yaadein — Stories that belong to you" },
      {
        name: "description",
        content:
          "Preserve grandparents' childhood memories in their own languages as hand-painted watercolor storybooks.",
      },
      { property: "og:title", content: "Yaadein — Stories that belong to you" },
      {
        property: "og:description",
        content:
          "Preserve grandparents' childhood memories in their own languages as hand-painted watercolor storybooks.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: WelcomeScreen,
});

function WelcomeScreen() {
  const { settings, updateSettings } = useStorybook();

  const cycleLanguage = () => {
    const idx = WELCOME_LANGUAGES.indexOf(
      settings.selectedInputLanguage as (typeof WELCOME_LANGUAGES)[number],
    );
    const next = WELCOME_LANGUAGES[(idx + 1) % WELCOME_LANGUAGES.length] ?? "Auto Detect";
    updateSettings({
      selectedInputLanguage: next,
      ...(next !== "Auto Detect" ? { originalLanguage: next } : {}),
    });
  };

  return (
    <StorybookShell className="overflow-hidden">
      <div className="relative flex min-h-dvh flex-1 flex-col justify-between sm:min-h-[844px]">
        {/* Full-screen watercolor hero artwork */}
        <img
          src="/illustrations/welcome-hero.png"
          alt="Grandmother and granddaughter looking over a sunlit Indian village"
          className="absolute inset-0 h-full w-full object-cover object-center"
        />
        <div
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              "linear-gradient(180deg, oklch(0.96 0.025 85 / 0.88) 0%, oklch(0.96 0.025 85 / 0.52) 34%, transparent 56%, oklch(0.28 0.03 60 / 0.22) 100%)",
          }}
        />

        {/* Top subtle language selector & Family Helper Mode toggle */}
        <header className="relative z-10 flex items-center justify-between gap-2 px-4 pt-4">
          <button
            type="button"
            onClick={cycleLanguage}
            aria-label="Switch spoken language"
            className="storybook-pill inline-flex min-h-[38px] items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium text-forest transition-transform active:scale-95"
          >
            <Globe className="h-3.5 w-3.5 text-sage" />
            <span>{settings.selectedInputLanguage}</span>
          </button>

          <button
            type="button"
            onClick={() => updateSettings({ familyHelperMode: !settings.familyHelperMode })}
            aria-pressed={settings.familyHelperMode}
            className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${
              settings.familyHelperMode
                ? "border-forest bg-forest text-primary-foreground"
                : "storybook-pill text-forest"
            }`}
          >
            <HeartHandshake className="h-3.5 w-3.5" />
            <span>{settings.familyHelperMode ? "Helper On" : "Helper Mode"}</span>
          </button>
        </header>

        {/* Centered YAADEIN serif wordmark */}
        <motion.div
          initial={settings.gentleAnimations ? { opacity: 0, y: 12 } : false}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.7, ease: "easeOut" }}
          className="relative z-10 mt-6 flex flex-col items-center px-6 text-center"
        >
          <BotanicalLeafSprig className="mb-1 h-10 w-14" />
          <h1 className="max-w-full font-serif text-[clamp(2.5rem,11vw,3rem)] leading-none font-semibold tracking-[0.12em] text-forest">
            YAADEIN
          </h1>
          <p className="mt-2 font-serif text-lg tracking-wide text-ink/90">
            Stories that belong to you.
          </p>
          {settings.familyHelperMode && (
            <p className="mt-2 rounded-full bg-parchment/90 px-3 py-1 text-xs text-forest shadow-xs">
              Family Helper Mode active — guiding an elder together
            </p>
          )}
        </motion.div>

        {/* Bottom actions */}
        <motion.div
          initial={settings.gentleAnimations ? { opacity: 0, y: 16 } : false}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.75, delay: 0.15, ease: "easeOut" }}
          className="relative z-10 mt-auto flex flex-col items-center gap-3 px-6 pb-8"
        >
          <Link
            to="/record"
            className="storybook-pill inline-flex min-h-[54px] w-full max-w-[260px] items-center justify-center gap-2.5 rounded-full px-7 text-base font-medium text-ink transition-transform hover:scale-[1.01] active:scale-[0.98]"
          >
            <span>Begin Journey</span>
            <ArrowRight className="h-4 w-4 text-forest" />
          </Link>
          <Link
            to="/stories"
            className="rounded-full bg-parchment/80 px-4 py-1.5 text-xs font-medium text-forest underline-offset-4 backdrop-blur-xs hover:underline"
          >
            Open Family Bookshelf
          </Link>
        </motion.div>
      </div>
    </StorybookShell>
  );
}
