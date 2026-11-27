import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { ArrowRight, ChevronLeft, Mic, Play, Square, Volume2, X } from "lucide-react";
import { motion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { BotanicalCornerFlourish, StorybookShell } from "@/components/StorybookChrome";
import { playWarmChime, speakGentleLine, stopSpeaking } from "@/lib/audio-engine";
import { formatTimecode } from "@/lib/story-data";
import { useStorybook } from "@/lib/storybook-store";

const WAVEFORM_BARS = [
  18, 28, 16, 42, 30, 54, 24, 64, 46, 32, 72, 50, 38, 66, 28, 56, 44, 70, 36, 52, 24, 40, 26, 18,
];

const LANGUAGE_CHOICES = ["Auto Detect", "Kannada", "Hindi", "English"] as const;

export const Route = createFileRoute("/record")({
  head: () => ({
    meta: [
      { title: "Tell Us a Memory — Yaadein" },
      {
        name: "description",
        content: "Record a childhood memory in your own voice and language.",
      },
      { property: "og:title", content: "Tell Us a Memory — Yaadein" },
      {
        property: "og:description",
        content: "Record a childhood memory in your own voice and language.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: RecordMemoryScreen,
});

function RecordMemoryScreen() {
  const navigate = useNavigate();
  const { settings, updateSettings, saveDraft } = useStorybook();

  const [isRecording, setIsRecording] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [hasRecorded, setHasRecorded] = useState(false);
  const [isPreviewing, setIsPreviewing] = useState(false);
  const [recordedAudioUrl, setRecordedAudioUrl] = useState<string | null>(null);
  const [detectedLang, setDetectedLang] = useState<string>(
    settings.selectedInputLanguage === "Auto Detect" ? "Kannada" : settings.selectedInputLanguage,
  );

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const audioElRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    if (!isRecording) return;
    const interval = window.setInterval(() => {
      setElapsedSec((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(interval);
  }, [isRecording]);

  useEffect(() => {
    return () => {
      stopSpeaking();
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
        mediaRecorderRef.current.stop();
      }
    };
  }, []);

  const startRecording = async () => {
    stopSpeaking();
    setIsPreviewing(false);
    setElapsedSec(0);
    setHasRecorded(false);
    playWarmChime();

    if (settings.selectedInputLanguage === "Auto Detect") {
      setDetectedLang("Kannada");
    } else {
      setDetectedLang(settings.selectedInputLanguage);
    }

    // Attempt real microphone capture; gracefully fall back to demo voice capture if unavailable
    if (typeof navigator !== "undefined" && navigator.mediaDevices?.getUserMedia) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        const recorder = new MediaRecorder(stream);
        chunksRef.current = [];
        recorder.ondataavailable = (e) => {
          if (e.data.size > 0) chunksRef.current.push(e.data);
        };
        recorder.onstop = () => {
          const blob = new Blob(chunksRef.current, { type: "audio/webm" });
          const url = URL.createObjectURL(blob);
          setRecordedAudioUrl(url);
          stream.getTracks().forEach((t) => t.stop());
        };
        recorder.start();
        mediaRecorderRef.current = recorder;
      } catch {
        // Permission denied or headless browser — continue in gentle demo capture mode
        setRecordedAudioUrl(null);
      }
    }
    setIsRecording(true);
  };

  const stopRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
      mediaRecorderRef.current.stop();
    }
    setIsRecording(false);
    setHasRecorded(true);
    if (elapsedSec < 2) setElapsedSec(18);
    toast.success("Memory voice recording saved safely.");
  };

  const handleMicTap = () => {
    if (isRecording) {
      stopRecording();
    } else {
      void startRecording();
    }
  };

  const handlePreview = () => {
    if (isPreviewing) {
      audioElRef.current?.pause();
      stopSpeaking();
      setIsPreviewing(false);
      return;
    }
    setIsPreviewing(true);
    if (recordedAudioUrl) {
      const audio = new Audio(recordedAudioUrl);
      audioElRef.current = audio;
      audio.onended = () => setIsPreviewing(false);
      audio.play().catch(() => setIsPreviewing(false));
    } else {
      speakGentleLine(
        "When I was your age, during the July monsoons, we used to fold old newspapers into little white paper boats and race them down the rain-filled lane.",
        () => setIsPreviewing(false),
      );
    }
  };

  const handleContinueToProcessing = () => {
    if (isRecording) stopRecording();
    stopSpeaking();
    saveDraft({
      durationSec: Math.max(elapsedSec, 18),
      detectedLanguage: detectedLang,
      audioUrl: recordedAudioUrl,
      summary:
        "Ajji remembers making paper boats with her cousin during the July monsoons and racing them past the village tiled houses.",
      corrected: false,
      recordedAt: new Date().toISOString(),
    });
    void navigate({ to: "/processing" });
  };

  return (
    <StorybookShell className="overflow-hidden">
      <BotanicalCornerFlourish position="top-right" className="opacity-65" />
      <BotanicalCornerFlourish position="bottom-left" className="opacity-85" />
      <BotanicalCornerFlourish position="bottom-right" className="opacity-85" />

      {/* Header navigation */}
      <header className="relative z-10 flex items-center justify-between px-4 pt-4">
        <Link
          to="/"
          aria-label="Back to welcome"
          className="flex h-11 w-11 items-center justify-center rounded-full text-forest transition-colors hover:bg-parchment-deep"
        >
          <ChevronLeft className="h-6 w-6" />
        </Link>

        <button
          type="button"
          onClick={() =>
            speakGentleLine(
              "Tap the big green microphone button and tell us any childhood memory in your own language.",
            )
          }
          className="inline-flex items-center gap-1.5 rounded-full border border-border/70 bg-parchment/85 px-3 py-1.5 text-xs font-medium text-forest"
        >
          <Volume2 className="h-3.5 w-3.5 text-sage" />
          <span>Voice Guide</span>
        </button>

        <Link
          to="/stories"
          aria-label="Close to My Stories"
          className="flex h-11 w-11 items-center justify-center rounded-full text-forest transition-colors hover:bg-parchment-deep"
        >
          <X className="h-5 w-5" />
        </Link>
      </header>

      <main className="relative z-10 flex flex-1 flex-col items-center justify-between px-6 pt-4 pb-8 text-center">
        {/* Heading & prompt */}
        <div className="max-w-[320px]">
          <h1 className="font-serif text-[32px] leading-tight font-semibold text-ink">
            Tell us a memory...
          </h1>
          <p className="mt-2 font-serif text-[17px] leading-relaxed italic text-muted-foreground">
            Share a moment from your life that you wish your grandchildren could experience.
          </p>

          {/* Auto-detect language chips */}
          <div className="mt-4 flex flex-wrap items-center justify-center gap-1.5">
            {LANGUAGE_CHOICES.map((lang) => {
              const active = settings.selectedInputLanguage === lang;
              return (
                <button
                  key={lang}
                  type="button"
                  onClick={() => {
                    updateSettings({ selectedInputLanguage: lang });
                    setDetectedLang(lang === "Auto Detect" ? "Kannada" : lang);
                  }}
                  className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                    active
                      ? "bg-sage text-primary-foreground"
                      : "border border-border/80 bg-parchment/80 text-muted-foreground hover:text-forest"
                  }`}
                >
                  {lang}
                </button>
              );
            })}
          </div>
        </div>

        {/* Oversized sage-green microphone button */}
        <div className="my-4 flex flex-col items-center">
          <div className="relative flex h-48 w-48 items-center justify-center">
            <motion.span
              aria-hidden="true"
              animate={
                isRecording
                  ? { scale: [1, 1.18, 1], opacity: [0.32, 0.12, 0.32] }
                  : { scale: 1, opacity: 0.22 }
              }
              transition={{ duration: 2.2, repeat: isRecording ? Infinity : 0, ease: "easeInOut" }}
              className="absolute inset-0 rounded-full bg-sage"
            />
            <motion.span
              aria-hidden="true"
              animate={
                isRecording
                  ? { scale: [1, 1.1, 1], opacity: [0.45, 0.2, 0.45] }
                  : { scale: 1, opacity: 0.34 }
              }
              transition={{ duration: 1.8, repeat: isRecording ? Infinity : 0, ease: "easeInOut" }}
              className="absolute inset-5 rounded-full bg-sage"
            />
            <button
              type="button"
              onClick={handleMicTap}
              aria-label={isRecording ? "Stop recording memory" : "Tap to record memory"}
              className="relative z-10 flex h-32 w-32 items-center justify-center rounded-full bg-forest text-primary-foreground shadow-lg transition-transform hover:scale-[1.02] active:scale-95"
            >
              {isRecording ? (
                <Square className="h-10 w-10 fill-current" />
              ) : (
                <Mic className="h-12 w-12 stroke-[1.8]" />
              )}
            </button>
          </div>

          <p className="mt-2 font-serif text-xl font-medium text-ink">
            {isRecording
              ? `Listening... ${formatTimecode(elapsedSec)}`
              : hasRecorded
                ? `Memory captured (${formatTimecode(elapsedSec)})`
                : "Tap to record"}
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {isRecording
              ? `Auto-detected: ${detectedLang} · Speak naturally`
              : settings.familyHelperMode
                ? "Helper tip: Sit close and let them speak without rushing"
                : "No typing needed — your original voice is preserved"}
          </p>
        </div>

        {/* Decorative watercolor sound waveform */}
        <div
          aria-hidden="true"
          className="flex h-14 w-full max-w-[270px] items-center justify-center gap-1"
        >
          {WAVEFORM_BARS.map((height, idx) => (
            <motion.span
              key={idx}
              animate={
                isRecording || isPreviewing
                  ? {
                      height: [
                        Math.max(10, Math.round(height * 0.35)),
                        Math.min(52, Math.round(height * 0.78)),
                        Math.max(8, Math.round(height * 0.42)),
                      ],
                    }
                  : { height: Math.max(8, Math.round(height * 0.55)) }
              }
              transition={{
                duration: 0.75 + (idx % 5) * 0.14,
                repeat: isRecording || isPreviewing ? Infinity : 0,
                ease: "easeInOut",
              }}
              className="w-1.5 rounded-full bg-sage/80"
            />
          ))}
        </div>

        {/* Bottom controls: Preview + Turn into Story */}
        <div className="mt-4 flex w-full max-w-[290px] flex-col items-center gap-3">
          <div className="flex w-full items-center justify-center gap-3">
            <button
              type="button"
              onClick={handlePreview}
              className="storybook-pill inline-flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-full px-5 text-sm font-medium text-ink transition-transform active:scale-95"
            >
              {isPreviewing ? (
                <Square className="h-3.5 w-3.5 fill-forest text-forest" />
              ) : (
                <Play className="h-4 w-4 fill-forest text-forest" />
              )}
              <span>{isPreviewing ? "Stop" : "Preview"}</span>
            </button>

            <button
              type="button"
              onClick={handleContinueToProcessing}
              className="inline-flex min-h-[48px] flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-sage px-4 text-sm font-medium text-primary-foreground shadow-sm transition-transform hover:bg-forest active:scale-95"
            >
              <span>{hasRecorded ? "Continue" : "Use Sample"}</span>
              <ArrowRight className="h-4 w-4 shrink-0" />
            </button>
          </div>
        </div>
      </main>
    </StorybookShell>
  );
}