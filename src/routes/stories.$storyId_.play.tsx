import { IllustrationDiagnosticsPanel } from "@/components/IllustrationDiagnosticsPanel";
import { isIllustratingStory, PERSONAL_PLACEHOLDER } from "@/lib/storybook-pipeline";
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
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { StorybookShell } from "@/components/StorybookChrome";
import { monsoonRain, speakGentleLine, stopSpeaking } from "@/lib/audio-engine";
import { createNarrationCaption, revealNarrationCaption } from "@/lib/narration-captions";
import { formatTimecode, originalCaptionLanguage, type StoryItem } from "@/lib/story-data";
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
  const { getStoryById, storiesReady } = useStorybook();
  const story = getStoryById(storyId);
  if (!story?.scenes.length) {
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
  return <StoryPlayback key={story.id} story={story} />;
}

function StoryPlayback({ story }: { story: StoryItem }) {
  const { settings } = useStorybook();
  const personal = story.isSample === false;
  const reduceMotion = useReducedMotion();
  const animateWords = settings.gentleAnimations && !reduceMotion;
  const audioRef = useRef<HTMLAudioElement>(null);
  const captionRef = useRef<HTMLParagraphElement>(null);
  const [brokenImage, setBrokenImage] = useState("");
  const [isPlaying, setIsPlaying] = useState(!personal && settings.autoPlayStories);
  const [currentSec, setCurrentSec] = useState(personal ? 0 : 12);
  const [mediaDuration, setMediaDuration] = useState<number>();
  const [playbackError, setPlaybackError] = useState("");
  const duration = mediaDuration ?? story.durationSec;
  const [ambientRainOn, setAmbientRainOn] = useState(false);
  const [largeFont, setLargeFont] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [showOriginalScript, setShowOriginalScript] = useState(personal);
  const [fullCaptions, setFullCaptions] = useState(false);

  const currentSceneIndex = Math.max(
    0,
    story.scenes.reduce(
      (active, scene, index) => (currentSec >= scene.startSec ? index : active),
      0,
    ),
  );
  const activeScene = story.scenes[currentSceneIndex] ?? story.scenes[0]!;
  const captionText = showOriginalScript ? activeScene.originalCaption : activeScene.caption;
  const narration = useMemo(
    () => createNarrationCaption(captionText, activeScene.startSec, activeScene.endSec,
      story.captionSegments ?? [], showOriginalScript),
    [captionText, activeScene.startSec, activeScene.endSec, story.captionSegments, showOriginalScript],
  );
  const revealed = revealNarrationCaption(narration, currentSec >= duration ? activeScene.endSec : currentSec);


  useEffect(() => {
    const caption = captionRef.current;
    if (caption) caption.scrollTop = personal && !fullCaptions ? caption.scrollHeight : 0;
  }, [personal, fullCaptions, revealed.before, revealed.current, activeScene.id, captionText, largeFont]);

  useEffect(() => {
    if (personal || !isPlaying) return;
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
  }, [personal, isPlaying, story.durationSec]);

  useEffect(() => {
    if (personal) return;
    if (isPlaying) {
      speakGentleLine(activeScene.caption);
    } else {
      stopSpeaking();
    }
  }, [personal, isPlaying, activeScene.id, activeScene.caption]);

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

  const seek = (seconds: number) => {
    const position = Math.max(0, Math.min(duration, seconds));
    const audio = audioRef.current;
    if (personal && !audio) return;
    if (audio) {
      audio.currentTime = position;
      setCurrentSec(audio.currentTime);
    } else {
      setCurrentSec(position);
    }
  };

  const togglePlayback = async () => {
    const audio = audioRef.current;
    if (!personal) {
      if (currentSec >= duration) seek(0);
      setIsPlaying((playing) => !playing);
      return;
    }
    if (!audio || !story.audioUrl) {
      setPlaybackError("The original recording is unavailable.");
      return;
    }
    if (!audio.paused) {
      audio.pause();
      return;
    }
    if (audio.ended) seek(0);
    try {
      await audio.play();
      setPlaybackError("");
    } catch {
      setPlaybackError("The original recording could not be played.");
    }
  };

  const skipBy = (delta: number) => seek((audioRef.current?.currentTime ?? currentSec) + delta);
  const jumpToScene = (index: number) => seek(story.scenes[index]?.startSec ?? 0);
  const progressPercent = Math.min(100, (currentSec / Math.max(0.01, duration)) * 100);

  return (
    <StorybookShell className="overflow-hidden">
      {personal && story.audioUrl && (
        <audio
          ref={audioRef}
          src={story.audioUrl}
          preload="metadata"
          onDurationChange={({ currentTarget }) => {
            if (Number.isFinite(currentTarget.duration)) setMediaDuration(currentTarget.duration);
          }}
          onTimeUpdate={({ currentTarget }) => setCurrentSec(currentTarget.currentTime)}
          onSeeked={({ currentTarget }) => setCurrentSec(currentTarget.currentTime)}
          onPlay={() => setIsPlaying(true)}
          onPause={({ currentTarget }) => {
            setCurrentSec(currentTarget.currentTime);
            setIsPlaying(false);
          }}
          onEnded={({ currentTarget }) => {
            setCurrentSec(currentTarget.currentTime);
            setIsPlaying(false);
          }}
          onError={() => setPlaybackError("The original recording could not be loaded.")}
        />
      )}
      {/* Full-bleed watercolor scene stage */}
      <div
        className={`relative w-full overflow-hidden transition-all duration-300 ${
          isFullscreen ? "flex-1 min-h-[76dvh]" : "h-[63dvh] min-h-[450px] sm:h-[560px]"
        }`}
      >
        <AnimatePresence mode="wait">
          {activeScene.image && activeScene.image !== brokenImage ? (
            <motion.img
              key={activeScene.id}
              src={activeScene.image}
              onError={() => setBrokenImage(activeScene.image)}
              alt={activeScene.caption}
              initial={animateWords ? { opacity: 0.35, scale: 1.045, rotate: -0.45 } : false}
              animate={{ opacity: 1, scale: 1, rotate: 0 }}
              exit={animateWords ? { opacity: 0.35, scale: 1.012, rotate: 0.25 } : { opacity: 1 }}
              transition={{ duration: animateWords ? 0.85 : 0, ease: "easeOut" }}
              className="h-full w-full object-cover"
            />
          ) : (
            <motion.div key={activeScene.id} className="paper-surface relative h-full">
              <img
                src={personal ? PERSONAL_PLACEHOLDER : activeScene.placeholderImage ?? PERSONAL_PLACEHOLDER}
                alt=""
                className="h-full w-full object-cover"
              />
              <span className="absolute inset-x-4 top-20 mx-auto w-fit rounded-full bg-parchment px-3 py-1 text-center text-xs font-medium text-forest">
                {activeScene.imageStatus === "generating" && isIllustratingStory(story.id)
                  ? "Painting this page…"
                  : activeScene.imageStatus === "failed" || activeScene.imageStatus === "generating" || Boolean(activeScene.image)
                    ? "This illustration isn’t ready yet."
                    : "Unillustrated page"}
              </span>
            </motion.div>
          )}
        </AnimatePresence>

        {/* A light paper-cut vignette adds depth without modifying the watercolor artwork. */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            boxShadow:
              "inset 0 0 0 8px rgba(255,248,227,0.07), inset 0 0 46px 12px rgba(53,46,38,0.14)",
            background:
              "linear-gradient(165deg, rgba(255,247,215,0.10), transparent 43%, rgba(59,44,58,0.08))",
          }}
        />
        {/* A brief, decorative glimmer on each page turn; never loops during narration. */}
        {animateWords && (
          <motion.div
            key={`page-glimmer-${activeScene.id}`}
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 overflow-hidden"
            initial={{ opacity: 0 }}
            animate={{ opacity: [0, 0.8, 0] }}
            transition={{ duration: 1.85, times: [0, 0.35, 1], ease: "easeOut" }}
          >
            {[
              { left: "19%", top: "28%", delay: 0.12, size: 5 },
              { left: "74%", top: "19%", delay: 0.31, size: 4 },
              { left: "83%", top: "62%", delay: 0.48, size: 3 },
            ].map((glimmer) => (
              <motion.span
                key={glimmer.left}
                className="absolute rounded-full bg-[#fff0b8]"
                style={{
                  left: glimmer.left,
                  top: glimmer.top,
                  width: glimmer.size,
                  height: glimmer.size,
                  boxShadow: "0 0 12px 3px rgba(252,225,153,0.65)",
                }}
                initial={{ scale: 0.4 }}
                animate={{ scale: [0.4, 1.35, 0.4] }}
                transition={{ duration: 1.4, delay: glimmer.delay, ease: "easeInOut" }}
              />
            ))}
          </motion.div>
        )}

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
          <div className="w-full rounded-2xl bg-ink/80 px-4 py-2 text-center text-parchment shadow-lg backdrop-blur-sm">
            <p
              ref={captionRef}
              tabIndex={personal && (fullCaptions || largeFont) ? 0 : undefined}
              className={`font-serif leading-snug transition-all ${personal ? `min-h-[2.5em] overflow-y-auto break-words ${fullCaptions || largeFont ? "max-h-28" : "max-h-[2.6em]"}` : ""} ${
                largeFont ? "text-xl" : "text-[17px]"
              }`}
            >
              {personal && !fullCaptions ? (
                <>
                  {revealed.before}
                  {revealed.current && (
                    <motion.mark
                      key={`${activeScene.id}:${revealed.before}:${revealed.current}`}
                      initial={animateWords ? { opacity: 0.55 } : false}
                      animate={{ opacity: 1 }}
                      transition={{ duration: animateWords ? 0.16 : 0 }}
                      className="rounded-sm bg-parchment/20 text-parchment"
                    >
                      {revealed.current}
                    </motion.mark>
                  )}
                  {revealed.after}
                </>
              ) : captionText}
            </p>
            <div className="mt-1 flex flex-wrap items-center justify-center gap-x-2 text-xs text-parchment/90">
              <span>Page {currentSceneIndex + 1} of {story.scenes.length}</span>
              {activeScene.caption !== activeScene.originalCaption && (
                <button type="button" onClick={() => setShowOriginalScript((value) => !value)}
                  className="min-h-9 rounded px-2 underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2">
                  {showOriginalScript ? "Show English captions" : `Show ${originalCaptionLanguage(activeScene.originalCaption, story.language)} captions`}
                </button>
              )}
            </div>
          </div>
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
            max={duration}
            step="any"
            value={currentSec}
            aria-label="Story playback position"
            onChange={(e) => seek(Number(e.target.value))}
            className="h-1.5 w-full cursor-pointer appearance-none rounded-full bg-parchment-deep accent-sage"
            style={{
              background: `linear-gradient(to right, var(--sage) ${progressPercent}%, var(--parchment-deep) ${progressPercent}%)`,
            }}
          />
          <div className="mt-1.5 flex items-center justify-between text-xs font-medium text-muted-foreground tabular-nums">
            <span>{formatTimecode(currentSec)}</span>
            <span className="font-serif text-sm text-forest">{story.title}</span>
            <span>{formatTimecode(duration)}</span>
          </div>
        </div>

        {playbackError && (
          <p role="alert" className="text-sm text-ink">
            {playbackError}
          </p>
        )}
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
            onClick={() => void togglePlayback()}
            aria-label={
              isPlaying
                ? "Pause story narration"
                : currentSec >= duration
                  ? "Replay story narration"
                  : "Play story narration"
            }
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

        {personal && (
          <details
            className="mb-3 text-center text-xs text-forest"
            onToggle={(event) => setAdvancedOpen(event.currentTarget.open)}
          >
            <summary className="cursor-pointer font-medium">Advanced illustration options</summary>
            {story.scenes.some((scene) => scene.imagePrompt || scene.imageStatus === "failed") && <Link
              to="/processing"
              search={{ story: story.id }}
              className="mb-3 text-center text-xs font-medium text-forest underline"
            >
              Edit or retry illustrations
            </Link>}
            {advancedOpen && <IllustrationDiagnosticsPanel storyId={story.id} />}
          </details>
        )}

        {/* Utility row: Aa font size + Monsoon ambient audio */}
        <div className="flex flex-wrap items-center justify-between gap-2">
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

          {personal && (
            <label className="flex flex-col text-xs text-forest">
              Caption mode
              <select value={fullCaptions ? "full" : "follow"}
                onChange={(event) => setFullCaptions(event.target.value === "full")}
                className="min-h-11 rounded-md border border-border bg-parchment px-2 py-1">
                <option value="follow">Follow narration</option>
                <option value="full">Full captions</option>
              </select>
            </label>
          )}

          {!personal && (
            <Link
              to="/stories/$storyId/then-and-now"
              params={{ storyId: story.id }}
              className="text-xs font-medium text-forest underline-offset-4 hover:underline"
            >
              View Then & Now →
            </Link>
          )}

          {!personal && story.id === "paper-boats" && (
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
            {ambientRainOn ? <CloudRain className="h-4 w-4" /> : <Music className="h-4 w-4" />}
            <span>{ambientRainOn ? "Rain On" : "Monsoon"}</span>
          </button>
          )}
        </div>
      </section>
    </StorybookShell>
  );
}
