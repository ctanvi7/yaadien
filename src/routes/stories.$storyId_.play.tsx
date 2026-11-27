import { createFileRoute, Link } from "@tanstack/react-router";
import {
  ChevronLeft,
  CloudRain,
  Maximize2,
  Minimize2,
  Music,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useState } from "react";
import { StorybookShell } from "@/components/StorybookChrome";
import { monsoonRain, speakGentleLine, stopSpeaking } from "@/lib/audio-engine";
import { formatTimecode } from "@/lib/story-data";
import { useStorybook } from "@/lib/storybook-store";

export const Route = createFileRoute("/stories/$storyId_/play")({
  head: () => ({
    meta: [
      { title: "Story Player — Yaadein" },
      {
        name: "description",
        content: "Listen to narrated family watercolor storybooks with monsoon ambiance.",
      },
      { property: "og:title", content: "Story Player — Yaadein" },
      {
        property: "og:description",
        content: "Listen to narrated family watercolor storybooks with monsoon ambiance.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: StoryPlayerScreen,
});

function StoryPlayerScreen() {
  const { storyId } = Route.useParams();
  const { getStoryById, stories, settings } = useStorybook();
  const story = getStoryById(storyId) ?? stories[0]!;

  const [isPlaying, setIsPlaying] = useState(settings.autoPlayStories);
  const [currentSec, setCurrentSec] = useState(12);
  const [ambientRainOn, setAmbientRainOn] = useState(false);
  const [largeFont, setLargeFont] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showOriginalScript, setShowOriginalScript] = useState(false);

  const currentSceneIndex = Math.max(
    0,
    story.scenes.findIndex((s) => currentSec >= s.startSec && currentSec < s.endSec),
  );
  const activeScene = story.scenes[currentSceneIndex] ?? story.scenes[0]!;

  useEffect(() => {
    if (!isPlaying) return;
    const timer = window.setInterval(() => {
      setCurrentSec((prev) => {
        if (prev + 1 >= story.durationSec) {
          setIsPlaying(false);
          return story.durationSec;
        }
        return prev + 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isPlaying, story.durationSec]);

  useEffect(() => {
    if (isPlaying) {
      speakGentleLine(activeScene.caption);
    } else {
      stopSpeaking();
    }
  }, [isPlaying, activeScene.id, activeScene.caption]);

  useEffect(() => {
    if (ambientRainOn) {
      monsoonRain.start();
    } else {
      monsoonRain.stop();
    }
    return () => {
      monsoonRain.stop();
      stopSpeaking();
    };
  }, [ambientRainOn]);

  const skipBy = (delta: number) => {
    setCurrentSec((prev) => Math.max(0, Math.min(story.durationSec - 1, prev + delta)));
  };

  const jumpToScene = (index: number) => {
    const target = story.scenes[index];
    if (target) setCurrentSec(target.startSec);
  };

  const progressPercent = Math.min(100, (currentSec / Math.max(1, story.durationSec)) * 100);

  return (
    <StorybookShell className="overflow-hidden">
      {/* Full-bleed watercolor scene stage */}
      <div
        className={`relative w-full overflow-hidden transition-all duration-300 ${
          isFullscreen ? "flex-1 min-h-[76dvh]" : "h-[63dvh] min-h-[450px] sm:h-[560px]"
        }`}
      >
        <AnimatePresence mode="wait">
          <motion.img
            key={activeScene.id}
            src={activeScene.image}
            alt={activeScene.caption}
            initial={settings.gentleAnimations ? { opacity: 0.35, scale: 1.03 } : false}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0.35 }}
            transition={{ duration: 0.65, ease: "easeOut" }}
            className="h-full w-full object-cover"
          />
        </AnimatePresence>

        {/* Top overlay controls */}
        <div className="absolute inset-x-0 top-0 z-10 flex items-center justify-between px-4 pt-4">
          <Link
            to="/stories/$storyId"
            params={{ storyId: story.id }}
            aria-label="Back to story details"
            className="flex h-10 w-10 items-center justify-center rounded-full bg-parchment/85 text-forest shadow-sm backdrop-blur-xs"
          >
            <ChevronLeft className="h-5 w-5" />
          </Link>

          {/* Scene progress pills */}
          <div className="flex items-center gap-1.5 rounded-full bg-ink/45 px-3 py-1.5 backdrop-blur-xs">
            {story.scenes.map((scene, idx) => (
              <button
                key={scene.id}
                type="button"
                onClick={() => jumpToScene(idx)}
                aria-label={`Scene ${idx + 1}`}
                className={`h-2 rounded-full transition-all ${
                  idx === currentSceneIndex
                    ? "w-6 bg-parchment"
                    : "w-2 bg-parchment/45 hover:bg-parchment/75"
                }`}
              />
            ))}
          </div>

          <button
            type="button"
            onClick={() => setIsFullscreen((f) => !f)}
            aria-label={isFullscreen ? "Exit fullscreen" : "Expand illustration"}
            className="flex h-10 w-10 items-center justify-center rounded-full bg-parchment/85 text-forest shadow-sm backdrop-blur-xs"
          >
            {isFullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
          </button>
        </div>

        {/* Synchronized subtitle caption card */}
        <div className="absolute inset-x-4 bottom-4 z-10">
          <button
            type="button"
            onClick={() => setShowOriginalScript((s) => !s)}
            className="w-full rounded-2xl bg-ink/72 px-4 py-3 text-center text-parchment shadow-lg backdrop-blur-sm transition-all"
          >
            <p
              className={`font-serif leading-snug transition-all ${
                largeFont ? "text-xl" : "text-[17px]"
              }`}
            >
              {showOriginalScript ? activeScene.originalCaption : activeScene.caption}
            </p>
            <span className="mt-1 block text-[10px] tracking-wider uppercase text-parchment/75">
              Scene {currentSceneIndex + 1} of {story.scenes.length} · Tap for{" "}
              {showOriginalScript ? settings.translationLanguage : story.language}
            </span>
          </button>
        </div>
      </div>

      {/* Aged-paper audio player panel */}
      <section
        aria-label="Audio playback controls"
        className="paper-surface flex flex-1 flex-col justify-between px-5 pt-4 pb-6"
      >
        {/* Interactive progress slider & timecode */}
        <div>
          <input
            type="range"
            min={0}
            max={story.durationSec}
            value={currentSec}
            aria-label="Story playback position"
            onChange={(e) => setCurrentSec(Number(e.target.value))}
            className="h-1.5 w-full cursor-pointer appearance-none rounded-full bg-parchment-deep accent-sage"
            style={{
              background: `linear-gradient(to right, var(--sage) ${progressPercent}%, var(--parchment-deep) ${progressPercent}%)`,
            }}
          />
          <div className="mt-1.5 flex items-center justify-between text-xs font-medium text-muted-foreground tabular-nums">
            <span>{formatTimecode(currentSec)}</span>
            <span className="font-serif text-sm text-forest">{story.title}</span>
            <span>{formatTimecode(story.durationSec)}</span>
          </div>
        </div>

        {/* Main transport controls */}
        <div className="my-3 flex items-center justify-center gap-8">
          <button
            type="button"
            onClick={() => skipBy(-15)}
            aria-label="Rewind 15 seconds"
            className="relative flex h-12 w-12 items-center justify-center rounded-full text-ink transition-colors hover:bg-parchment-deep"
          >
            <RotateCcw className="h-6 w-6 stroke-[1.7]" />
            <span className="absolute text-[9px] font-semibold">15</span>
          </button>

          <button
            type="button"
            onClick={() => setIsPlaying((p) => !p)}
            aria-label={isPlaying ? "Pause story narration" : "Play story narration"}
            className="flex h-16 w-16 items-center justify-center rounded-full bg-sage text-primary-foreground shadow-md transition-transform hover:bg-forest active:scale-95"
          >
            {isPlaying ? (
              <Pause className="h-7 w-7 fill-current" />
            ) : (
              <Play className="ml-0.5 h-7 w-7 fill-current" />
            )}
          </button>

          <button
            type="button"
            onClick={() => skipBy(15)}
            aria-label="Forward 15 seconds"
            className="relative flex h-12 w-12 items-center justify-center rounded-full text-ink transition-colors hover:bg-parchment-deep"
          >
            <RotateCw className="h-6 w-6 stroke-[1.7]" />
            <span className="absolute text-[9px] font-semibold">15</span>
          </button>
        </div>

        {/* Utility row: Aa font size + Monsoon ambient audio */}
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={() => setLargeFont((v) => !v)}
            aria-pressed={largeFont}
            aria-label="Toggle larger caption text"
            className={`inline-flex h-10 items-center gap-1.5 rounded-full border px-3.5 text-sm font-semibold transition-colors ${
              largeFont
                ? "border-forest bg-forest text-primary-foreground"
                : "border-border bg-parchment text-ink"
            }`}
          >
            <span>Aa</span>
          </button>

          <Link
            to="/stories/$storyId/then-and-now"
            params={{ storyId: story.id }}
            className="text-xs font-medium text-forest underline-offset-4 hover:underline"
          >
            View Then & Now →
          </Link>

          <button
            type="button"
            onClick={() => setAmbientRainOn((v) => !v)}
            aria-pressed={ambientRainOn}
            aria-label="Toggle ambient monsoon rain sound"
            className={`inline-flex h-10 items-center gap-1.5 rounded-full border px-3.5 text-xs font-medium transition-colors ${
              ambientRainOn
                ? "border-monsoon bg-monsoon text-primary-foreground"
                : "border-border bg-parchment text-ink"
            }`}
          >
            {ambientRainOn ? (
              <CloudRain className="h-4 w-4" />
            ) : (
              <Music className="h-4 w-4" />
            )}
            <span>{ambientRainOn ? "Rain On" : "Monsoon"}</span>
          </button>
        </div>
      </section>
    </StorybookShell>
  );
}