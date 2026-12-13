import { storyEvent, storyJobId } from "@/lib/story-events";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import {
  AlertCircle,
  ArrowRight,
  ChevronLeft,
  Mic,
  Pause,
  Play,
  RotateCcw,
  Square,
  Upload,
  Volume2,
  X,
} from "lucide-react";
import { motion } from "motion/react";
import { useCallback, useEffect, useRef, useState, type ChangeEvent } from "react";
import { toast } from "sonner";
import { BotanicalCornerFlourish, StorybookShell } from "@/components/StorybookChrome";
import { playWarmChime, speakGentleLine, stopSpeaking } from "@/lib/audio-engine";
import {
  measureAudioDuration,
  normalizeAudioMimeType,
  pickSupportedAudioMimeType,
} from "@/lib/audio-utils";
import { MAX_UPLOAD_BYTES } from "@/lib/recording-transcription";
import { AUTO_LANGUAGE } from "@/lib/story-language";
import { formatTimecode } from "@/lib/story-data";
import { useStorybook } from "@/lib/storybook-store";

const WAVEFORM_BARS = [
  18, 28, 16, 42, 30, 54, 24, 64, 46, 32, 72, 50, 38, 66, 28, 56, 44, 70, 36, 52, 24, 40, 26, 18,
];

const LANGUAGE_CHOICES = [AUTO_LANGUAGE, "Kannada", "Hindi", "Tamil", "Telugu", "English"] as const;

type CaptureState = "idle" | "recording" | "paused" | "processing-audio" | "ready";

interface CapturedAudio {
  blob: Blob;
  mimeType: string;
  durationSec: number;
  url: string;
  source: "recording" | "upload";
  fileName?: string;
}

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

  const [captureState, setCaptureState] = useState<CaptureState>("idle");
  const [elapsedSec, setElapsedSec] = useState(0);
  const [isPreviewing, setIsPreviewing] = useState(false);
  const [captured, setCaptured] = useState<CapturedAudio | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSavingDraft, setIsSavingDraft] = useState(false);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const activeElapsedMsRef = useRef(0);
  const segmentStartMsRef = useRef<number | null>(null);
  const capturedUrlRef = useRef<string | null>(null);

  const stopMediaTracks = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
  }, []);

  const replaceCaptured = useCallback((next: CapturedAudio | null) => {
    if (audioElRef.current) {
      audioElRef.current.pause();
      audioElRef.current.src = "";
      audioElRef.current = null;
    }
    setIsPreviewing(false);
    if (capturedUrlRef.current) {
      URL.revokeObjectURL(capturedUrlRef.current);
      capturedUrlRef.current = null;
    }
    if (next) {
      capturedUrlRef.current = next.url;
    }
    setCaptured(next);
  }, []);

  useEffect(() => {
    if (captureState !== "recording") return;
    const interval = window.setInterval(() => {
      const runningMs =
        segmentStartMsRef.current !== null ? Date.now() - segmentStartMsRef.current : 0;
      setElapsedSec(Math.floor((activeElapsedMsRef.current + runningMs) / 1000));
    }, 250);
    return () => window.clearInterval(interval);
  }, [captureState]);

  useEffect(() => {
    return () => {
      stopSpeaking();
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
        mediaRecorderRef.current.stop();
      }
      stopMediaTracks();
      if (audioElRef.current) {
        audioElRef.current.pause();
        audioElRef.current.src = "";
      }
      if (capturedUrlRef.current) {
        URL.revokeObjectURL(capturedUrlRef.current);
        capturedUrlRef.current = null;
      }
    };
  }, [stopMediaTracks]);

  const finalizeAudioBlob = useCallback(
    async (
      blob: Blob,
      rawMime: string | undefined,
      source: "recording" | "upload",
      fallbackSec?: number,
      fileName?: string,
    ) => {
      setCaptureState("processing-audio");
      setErrorMessage(null);

      if (blob.size === 0) {
        replaceCaptured(null);
        setCaptureState("idle");
        setErrorMessage("No audio was captured. Please record again or upload an audio file.");
        return;
      }
      if (source === "upload" && blob.size > MAX_UPLOAD_BYTES) {
        replaceCaptured(null);
        setCaptureState("idle");
        setErrorMessage("This upload exceeds 128 MiB. Choose a smaller audio file.");
        return;
      }

      const mimeType = normalizeAudioMimeType(rawMime || blob.type, fileName);
      const normalizedBlob = blob.type === mimeType ? blob : new Blob([blob], { type: mimeType });

      try {
        const durationSec = await measureAudioDuration(normalizedBlob, fallbackSec);
        if (!Number.isFinite(durationSec) || durationSec <= 0) {
          throw new Error("Could not determine playable audio duration.");
        }
        const url = URL.createObjectURL(normalizedBlob);
        replaceCaptured({
          blob: normalizedBlob,
          mimeType,
          durationSec,
          url,
          source,
          ...(fileName ? { fileName } : {}),
        });
        setElapsedSec(Math.round(durationSec));
        setCaptureState("ready");
        toast.success(
          source === "upload"
            ? "Audio file ready to preview and continue."
            : "Memory voice recording captured safely.",
        );
      } catch (err) {
        replaceCaptured(null);
        setCaptureState("idle");
        setErrorMessage(
          err instanceof Error
            ? err.message
            : "This audio could not be played. Please try recording again or uploading another audio file.",
        );
      }
    },
    [replaceCaptured],
  );

  const startRecording = async () => {
    stopSpeaking();
    setErrorMessage(null);
    replaceCaptured(null);
    setElapsedSec(0);
    activeElapsedMsRef.current = 0;
    segmentStartMsRef.current = null;

    if (
      typeof navigator === "undefined" ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === "undefined"
    ) {
      setErrorMessage(
        "Microphone recording is not supported in this browser. You can upload an audio file below instead.",
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const preferredMime = pickSupportedAudioMimeType();
      const recorder = new MediaRecorder(stream, {
        ...(preferredMime ? { mimeType: preferredMime } : {}),
        audioBitsPerSecond: 48000,
      });
      chunksRef.current = [];

      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) {
          chunksRef.current.push(e.data);
        }
      };

      recorder.onerror = () => {
        stopMediaTracks();
        setCaptureState("idle");
        setErrorMessage(
          "Recording encountered an error. Please try again or upload an audio file.",
        );
      };

      recorder.onstop = () => {
        stopMediaTracks();
        const actualMime =
          recorder.mimeType || preferredMime || chunksRef.current[0]?.type || "audio/webm";
        const rawBlob = new Blob(chunksRef.current, { type: actualMime });
        chunksRef.current = [];
        const fallbackSec =
          activeElapsedMsRef.current > 0 ? activeElapsedMsRef.current / 1000 : undefined;
        void finalizeAudioBlob(rawBlob, actualMime, "recording", fallbackSec);
      };

      playWarmChime();
      recorder.start(250);
      mediaRecorderRef.current = recorder;
      segmentStartMsRef.current = Date.now();
      setCaptureState("recording");
    } catch (err) {
      stopMediaTracks();
      setCaptureState("idle");
      const name = err instanceof Error ? err.name : "";
      if (name === "NotAllowedError" || name === "PermissionDeniedError") {
        setErrorMessage(
          "Microphone permission was denied. Allow microphone access or upload a recorded audio file below.",
        );
      } else if (name === "NotFoundError" || name === "DevicesNotFoundError") {
        setErrorMessage(
          "No microphone was detected on this device. You can upload a recorded audio file below.",
        );
      } else {
        setErrorMessage(
          "Could not start microphone recording. You can upload a recorded audio file below.",
        );
      }
    }
  };

  const pauseRecording = () => {
    const recorder = mediaRecorderRef.current;
    if (!recorder || recorder.state !== "recording") return;
    if (typeof recorder.pause !== "function") {
      setErrorMessage("Pause is not supported by this browser. Tap Stop when finished.");
      return;
    }
    try {
      recorder.pause();
      if (segmentStartMsRef.current !== null) {
        activeElapsedMsRef.current += Date.now() - segmentStartMsRef.current;
        segmentStartMsRef.current = null;
      }
      setElapsedSec(Math.floor(activeElapsedMsRef.current / 1000));
      setCaptureState("paused");
    } catch {
      setErrorMessage("Could not pause recording on this device.");
    }
  };

  const resumeRecording = () => {
    const recorder = mediaRecorderRef.current;
    if (!recorder || recorder.state !== "paused") return;
    try {
      recorder.resume();
      segmentStartMsRef.current = Date.now();
      setCaptureState("recording");
    } catch {
      setErrorMessage("Could not resume recording on this device.");
    }
  };

  const stopRecording = () => {
    const recorder = mediaRecorderRef.current;
    if (segmentStartMsRef.current !== null) {
      activeElapsedMsRef.current += Date.now() - segmentStartMsRef.current;
      segmentStartMsRef.current = null;
    }
    if (recorder && recorder.state !== "inactive") {
      setCaptureState("processing-audio");
      recorder.stop();
    } else {
      stopMediaTracks();
      setCaptureState("idle");
    }
  };

  const handleMicTap = () => {
    if (captureState === "recording" || captureState === "paused") {
      stopRecording();
    } else if (captureState !== "processing-audio") {
      void startRecording();
    }
  };

  const handleFileUpload = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (
      file.type &&
      !file.type.startsWith("audio/") &&
      file.type !== "application/octet-stream" &&
      file.type !== "application/ogg" &&
      !/^video\/(mp4|webm)$/.test(file.type)
    ) {
      setErrorMessage("Please select an audio file.");
      return;
    }
    stopSpeaking();
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
      mediaRecorderRef.current.stop();
    }
    stopMediaTracks();
    void finalizeAudioBlob(file, file.type, "upload", undefined, file.name);
  };

  const handlePreview = () => {
    if (!captured) return;
    if (isPreviewing) {
      audioElRef.current?.pause();
      setIsPreviewing(false);
      return;
    }
    stopSpeaking();
    const audio = new Audio(captured.url);
    audioElRef.current = audio;
    audio.onended = () => setIsPreviewing(false);
    audio.onerror = () => {
      setIsPreviewing(false);
      setErrorMessage("Could not play back this audio file.");
    };
    setIsPreviewing(true);
    audio.play().catch(() => {
      setIsPreviewing(false);
      setErrorMessage("Audio playback was blocked. Tap Preview again to listen.");
    });
  };

  const handleContinueToProcessing = async () => {
    if (!captured || captureState !== "ready" || isSavingDraft) return;
    stopSpeaking();
    audioElRef.current?.pause();
    setIsPreviewing(false);
    setIsSavingDraft(true);
    const started = Date.now();
    const recordedAt = new Date(started).toISOString();
    try {
      await saveDraft({
        audioBlob: captured.blob,
        mimeType: captured.mimeType,
        durationSec: captured.durationSec,
        source: captured.source,
        ...(captured.fileName ? { fileName: captured.fileName } : {}),
        detectedLanguage: AUTO_LANGUAGE,
        languageHint: settings.selectedInputLanguage,
        recordedAt,
      });
      storyEvent("recording_saved", storyJobId(recordedAt), started, "SAVED", false, true);
      void navigate({ to: "/processing", search: { submit: "1" } });
    } catch {
      setErrorMessage("Could not save your audio draft locally. Please check browser storage.");
    } finally {
      setIsSavingDraft(false);
    }
  };

  const isRecording = captureState === "recording";
  const isPaused = captureState === "paused";
  const isActive = isRecording || isPaused;
  const canContinue = captureState === "ready" && captured !== null && !isSavingDraft;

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
        <div className="my-3 flex flex-col items-center">
          <div className="relative flex h-44 w-44 items-center justify-center">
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
              disabled={captureState === "processing-audio"}
              aria-label={isActive ? "Stop recording memory" : "Tap to record memory"}
              className="relative z-10 flex h-32 w-32 items-center justify-center rounded-full bg-forest text-primary-foreground shadow-lg transition-transform hover:scale-[1.02] active:scale-95 disabled:opacity-60"
            >
              {isActive ? (
                <Square className="h-10 w-10 fill-current" />
              ) : (
                <Mic className="h-12 w-12 stroke-[1.8]" />
              )}
            </button>
          </div>

          <p className="mt-2 font-serif text-xl font-medium text-ink">
            {isRecording
              ? `Listening... ${formatTimecode(elapsedSec)}`
              : isPaused
                ? `Paused · ${formatTimecode(elapsedSec)}`
                : captureState === "processing-audio"
                  ? "Checking audio..."
                  : captured
                    ? `Ready (${formatTimecode(captured.durationSec)})`
                    : "Tap to record"}
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {isRecording
              ? `Language hint: ${settings.selectedInputLanguage} · Speak naturally`
              : isPaused
                ? "Tap Resume to continue or Stop when finished"
                : captured?.fileName
                  ? `Uploaded: ${captured.fileName}`
                  : settings.familyHelperMode
                    ? "Helper tip: Sit close and let them speak without rushing"
                    : "No typing needed — your original voice is preserved"}
          </p>

          {isActive && (
            <div className="mt-2.5 flex items-center gap-2">
              <button
                type="button"
                onClick={isPaused ? resumeRecording : pauseRecording}
                className="storybook-pill inline-flex min-h-[38px] items-center gap-1.5 rounded-full px-4 text-xs font-medium text-forest"
              >
                {isPaused ? (
                  <Play className="h-3.5 w-3.5 fill-current" />
                ) : (
                  <Pause className="h-3.5 w-3.5" />
                )}
                <span>{isPaused ? "Resume" : "Pause"}</span>
              </button>
              <button
                type="button"
                onClick={stopRecording}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full bg-forest px-4 text-xs font-medium text-primary-foreground"
              >
                <Square className="h-3 w-3 fill-current" />
                <span>Finish</span>
              </button>
            </div>
          )}
        </div>

        {errorMessage && (
          <div
            role="alert"
            className="mb-2 flex w-full max-w-[320px] items-start gap-2 rounded-2xl border border-terracotta/40 bg-parchment-deep/95 px-3.5 py-2.5 text-left text-xs text-ink"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-terracotta" />
            <span>{errorMessage}</span>
          </div>
        )}

        {/* Decorative watercolor sound waveform */}
        <div
          aria-hidden="true"
          className="flex h-12 w-full max-w-[270px] items-center justify-center gap-1"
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
        <div className="mt-3 flex w-full max-w-[310px] flex-col items-center gap-2.5">
          <div className="flex w-full items-center justify-center gap-3">
            <button
              type="button"
              onClick={handlePreview}
              disabled={!captured || isActive}
              className="storybook-pill inline-flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-full px-4 text-sm font-medium text-ink transition-transform active:scale-95 disabled:cursor-not-allowed disabled:opacity-45"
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
              onClick={() => void handleContinueToProcessing()}
              disabled={!canContinue}
              className="inline-flex min-h-[48px] flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-sage px-4 text-sm font-medium text-primary-foreground shadow-sm transition-transform hover:bg-forest active:scale-95 disabled:cursor-not-allowed disabled:opacity-45"
            >
              <span>{isSavingDraft ? "Saving..." : "Continue"}</span>
              <ArrowRight className="h-4 w-4 shrink-0" />
            </button>
          </div>

          <p className="text-center text-xs text-muted-foreground">
            Automatic transcription supports up to 30 minutes and 128 MiB.
          </p>
          <div className="flex w-full items-center justify-between gap-2 pt-0.5 text-xs">
            <input
              ref={fileInputRef}
              type="file"
              accept="audio/*"
              onChange={handleFileUpload}
              className="hidden"
              aria-label="Upload audio file"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={isActive}
              className="inline-flex items-center gap-1.5 rounded-full border border-border/80 bg-parchment/85 px-3 py-1.5 font-medium text-forest transition-colors hover:bg-parchment-deep disabled:opacity-45"
            >
              <Upload className="h-3.5 w-3.5" />
              <span>Upload Audio</span>
            </button>

            {captured ? (
              <button
                type="button"
                onClick={() => {
                  replaceCaptured(null);
                  setElapsedSec(0);
                  setCaptureState("idle");
                  setErrorMessage(null);
                }}
                className="inline-flex items-center gap-1 text-muted-foreground hover:text-forest"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Clear</span>
              </button>
            ) : (
              <Link
                to="/stories/$storyId/play"
                params={{ storyId: "paper-boats" }}
                className="font-medium text-muted-foreground underline-offset-4 hover:text-forest hover:underline"
              >
                Try Sample Story →
              </Link>
            )}
          </div>
        </div>
      </main>
    </StorybookShell>
  );
}
