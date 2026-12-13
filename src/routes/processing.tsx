import { storyEvent, storyJobId } from "@/lib/story-events";
import { fallbackStoryTitle, storyLanguage } from "@/lib/story-language";
import { recordIllustrationDiagnostics } from "@/lib/illustration-diagnostics";
import {
  isIllustratingStory,
  openApprovedStorybook,
  withinDeadline,
} from "@/lib/storybook-pipeline";
import { splitLocalStoryBeats } from "@/lib/local-visual-plan";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import {
  AlertCircle,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Mic,
  RefreshCw,
  Send,
  Sparkles,
  Square,
  Volume2,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { StorybookPreparation } from "@/components/StorybookPreparation";
import { StorybookShell } from "@/components/StorybookChrome";
import { speakGentleLine, stopSpeaking } from "@/lib/audio-engine";
import {
  base64ToBlob,
  blobToBase64,
  normalizeAudioMimeType,
  pickSupportedAudioMimeType,
} from "@/lib/audio-utils";
import {
  applyMemoryCorrectionFn,
  generateSceneImageFn,
  getAiStatusFn,
  transcribeMemoryFn,
} from "@/lib/gemini.functions";
import type { AiStatusResult, TranscriptSegment } from "@/lib/gemini-types";
import {
  loadPersonalStoryById,
  markManualStoryImage,
  type PersistedPersonalStory,
  type PersistedDraftRecord,
  type PersistedSceneRecord,
} from "@/lib/media-db";
import {
  canSaveAutomaticTranscript,
  canStartTranscription,
  MAX_TRANSCRIPT_LENGTH,
  prepareTranscriptReview,
} from "@/lib/transcript-review";
import { transcribeRecording } from "@/lib/recording-transcription";
import { formatTimecode } from "@/lib/story-data";
import { useStorybook } from "@/lib/storybook-store";

const PROCESSING_STEPS = [
  "Understanding your story",
  "Creating scenes",
  "Adding beautiful illustrations",
];

type Stage =
  | "checking"
  | "ready-to-submit"
  | "transcribing"
  | "review"
  | "planning-scenes"
  | "generating-images"
  | "images-partial"
  | "error";

export const Route = createFileRoute("/processing")({
  validateSearch: (
    search: Record<string, unknown>,
  ): { submit?: string; story?: string; prepare?: string } => ({
    ...(search["prepare"] === "1" ? { prepare: "1" } : {}),
    ...(search["submit"] === "1" ? { submit: "1" } : {}),
    ...(typeof search["story"] === "string" && /^memory-[a-zA-Z0-9-]+$/.test(search["story"])
      ? { story: search["story"] }
      : {}),
  }),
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
  const { story, prepare } = Route.useSearch();
  return story && prepare ? <StorybookPreparation storyId={story} /> : <ProcessingWorkflow />;
}

function ProcessingWorkflow() {
  const navigate = useNavigate();
  const { submit, story: recoveryId } = Route.useSearch();
  const {
    draft,
    draftReady,
    patchDraft,
    saveDraft,
    persistPersonalStory,
    patchPersonalStoryScene,
  } = useStorybook();

  const [aiStatus, setAiStatus] = useState<AiStatusResult | null>(null);
  const [stage, setStage] = useState<Stage>("checking");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSpeakingSummary, setIsSpeakingSummary] = useState(false);
  const [showVerbatim, setShowVerbatim] = useState(false);
  const [correctionText, setCorrectionText] = useState("");
  const [isApplyingCorrection, setIsApplyingCorrection] = useState(false);
  const [isRecordingCorrection, setIsRecordingCorrection] = useState(false);
  const [createdStory, setCreatedStory] = useState<PersistedPersonalStory | null>(null);
  const [sceneEdit, setSceneEdit] = useState<{ id: string; description: string } | null>(null);
  const [retryingSceneId, setRetryingSceneId] = useState<string | null>(null);
  const [audioOnlyTitle, setAudioOnlyTitle] = useState("");
  const [editingTranscript, setEditingTranscript] = useState(false);
  const [manualTranscript, setManualTranscript] = useState("");
  const [savingTranscript, setSavingTranscript] = useState(false);
  const [transcriptionNotice, setTranscriptionNotice] = useState("");
  const [slowTranscription, setSlowTranscription] = useState(false);
  const [transcriptionFailed, setTranscriptionFailed] = useState(false);
  const [canRetryTranscription, setCanRetryTranscription] = useState(false);
  const [isSavingAudioOnly, setIsSavingAudioOnly] = useState(false);

  const activeTranscription = useRef(false);
  const manualOverride = useRef(false);
  const activeGeneration = useRef(false);
  const activeRetry = useRef(false);
  const autoSubmittedRef = useRef(false);
  const corrRecorderRef = useRef<MediaRecorder | null>(null);
  const corrStreamRef = useRef<MediaStream | null>(null);
  const corrChunksRef = useRef<Blob[]>([]);

  useEffect(() => {
    let cancelled = false;
    void withinDeadline(getAiStatusFn(), 3000)
      .then((status) => {
        if (!cancelled) setAiStatus(status);
      })
      .catch(() => {
        if (!cancelled) {
          setAiStatus({
            configured: false,
            textModel: "gemini-2.5-flash",
            imageModel: "gemini-2.5-flash-image",
          });
        }
      });
    return () => {
      cancelled = true;
      stopSpeaking();
      if (corrRecorderRef.current && corrRecorderRef.current.state !== "inactive") {
        corrRecorderRef.current.stop();
      }
      corrStreamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  useEffect(() => {
    if (!recoveryId || activeGeneration.current) return;
    let cancelled = false;
    void loadPersonalStoryById(recoveryId).then((story) => {
      if (cancelled) return;
      if (story) {
        setCreatedStory(story);
        setStage("images-partial");
      } else {
        setErrorMessage("This saved story is unavailable on this device.");
        setStage("error");
      }
    });
    return () => {
      cancelled = true;
    };
  }, [recoveryId]);

  useEffect(() => {
    if (stage !== "transcribing") return;
    const timer = setTimeout(() => setSlowTranscription(true), 10_000);
    return () => clearTimeout(timer);
  }, [stage]);

  const runTranscription = useCallback(
    async (retry = false) => {
      if (!draft || draft.verbatimTranscript || activeTranscription.current || !aiStatus) return;
      activeTranscription.current = true;
      manualOverride.current = false;
      setTranscriptionFailed(false);
      setCanRetryTranscription(false);
      setSlowTranscription(false);
      setTranscriptionNotice("");
      setStage("transcribing");
      setErrorMessage(null);
      const attempt = `${Date.now()}-${Math.random()}`;
      const canApply = (stored: PersistedDraftRecord) =>
        !manualOverride.current &&
        stored.transcriptionAttempt === attempt &&
        canSaveAutomaticTranscript(stored, draft.recordedAt);
      try {
        const claimed = await patchDraft(
          { transcriptionState: "started", transcriptionAttempt: attempt },
          (stored) => canStartTranscription(stored, draft.recordedAt, retry, true),
        );
        if (manualOverride.current) return;
        if (!claimed) {
          setTranscriptionNotice("Automatic transcription was already started for this recording.");
          setTranscriptionFailed(true);
          setStage("error");
          return;
        }
        const started = Date.now();
        const job = storyJobId(draft.recordedAt);
        storyEvent("transcription_started", job, started, "DISPATCHED", true, true);
        const review = await transcribeRecording(
          draft,
          (data) =>
            transcribeMemoryFn({
              data: {
                ...data,
                ...(draft.languageHint ? { languageHint: draft.languageHint } : {}),
              },
            }),
          aiStatus.transcriptionClientTimeoutMs,
          () => manualOverride.current,
        );
        storyEvent(
          "transcription_completed",
          job,
          started,
          review.mode === "automatic" ? "SUCCESS" : (review.code ?? "FAILED"),
          true,
          true,
        );
        if (manualOverride.current) return;
        if (review.mode === "manual") {
          await patchDraft({ transcriptionState: "settled" }, canApply);
          if (manualOverride.current) return;
          const notices: Record<string, string> = {
            TRANSCRIPTION_ACCESS_DENIED:
              "The speech service denied access. Check the configured credentials.",
            TRANSCRIPTION_MODEL_UNAVAILABLE: "The selected speech model is unavailable.",
            TRANSCRIPTION_REJECTED: "The service rejected this audio format or request.",
            UPSTREAM_ERROR:
              "Could not reach the speech service. Check your connection and try again.",
            INVALID_RESPONSE: "No complete, intelligible transcript was returned.",
            TRANSCRIPT_TOO_LONG:
              "The transcript exceeds 20,000 characters. Shorten it for review or save the full audio.",
            AI_NOT_CONFIGURED: "Automatic transcription hasn’t been configured.",
            INVALID_AUDIO: "This recording format couldn’t be transcribed.",
            PAYLOAD_TOO_LARGE:
              "Automatic transcription supports up to 30 minutes and 128 MiB. The original is saved.",
            TRANSCRIPTION_RATE_LIMITED: "The transcription service has reached its usage limit.",
            TRANSCRIPTION_UNAVAILABLE: "The transcription service is temporarily unavailable.",
            UPSTREAM_TIMEOUT: "The transcription service ran out of time.",
            CLIENT_TIMEOUT: "The transcription request stopped responding.",
          };
          const notice =
            notices[review.code] ?? "The service could not produce a complete transcript.";
          if (review.partial)
            setManualTranscript(
              (current) => current || review.partial.slice(0, MAX_TRANSCRIPT_LENGTH),
            );
          setTranscriptionNotice(
            review.partial
              ? notice + " The text below is incomplete. Check it against the original audio."
              : notice,
          );
          setCanRetryTranscription(
            !["INVALID_AUDIO", "PAYLOAD_TOO_LARGE", "AI_NOT_CONFIGURED"].includes(review.code),
          );
          setTranscriptionFailed(true);
          setStage("error");
          return;
        }
        const res = review.result;
        if (!res.ok) return;
        const saved = await patchDraft(
          {
            transcriptionState: "settled",
            detectedLanguage: storyLanguage(res.data.verbatimTranscript, res.data.detectedLanguage),
            verbatimTranscript: res.data.verbatimTranscript,
            approvedTranscript: res.data.verbatimTranscript,
            englishTranslation: res.data.englishTranslation,
            summary: res.data.summary,
            facts: res.data.facts,
            clarifier: res.data.clarifier,
            segments: res.data.segments,
            corrected: false,
          },
          canApply,
        );
        if (manualOverride.current) return;
        if (saved) setStage("review");
        else {
          setTranscriptionNotice("This recording changed while transcription was running.");
          setTranscriptionFailed(true);
          setStage("error");
        }
      } catch {
        if (manualOverride.current) return;
        await patchDraft({ transcriptionState: "settled" }, canApply).catch(() => false);
        if (manualOverride.current) return;
        setTranscriptionNotice("Automatic transcription could not be completed.");
        setCanRetryTranscription(true);
        setTranscriptionFailed(true);
        setStage("error");
      } finally {
        activeTranscription.current = false;
      }
    },
    [aiStatus, draft, patchDraft],
  );

  const useManualTranscription = () => {
    if (!draft) return;
    manualOverride.current = true;
    setEditingTranscript(true);
    setStage("review");
    void patchDraft(
      { transcriptionState: "manual" },
      (stored) => stored.recordedAt === draft.recordedAt,
    ).catch(() => {});
  };

  useEffect(() => {
    if (
      recoveryId ||
      activeGeneration.current ||
      activeTranscription.current ||
      editingTranscript ||
      transcriptionFailed ||
      !draftReady ||
      aiStatus === null
    )
      return;
    if (!draft) {
      setStage("ready-to-submit");
      return;
    }
    if (draft.verbatimTranscript && draft.summary) {
      setStage("review");
      return;
    }
    if (!(aiStatus.transcriptionConfigured ?? aiStatus.configured)) {
      setStage("ready-to-submit");
      return;
    }
    if (draft.transcriptionState) {
      setCanRetryTranscription(draft.transcriptionState !== "manual");
      setTranscriptionNotice(
        draft.transcriptionState === "started"
          ? "A previous request may still be running. Retry only if it was interrupted."
          : "Your recording is saved. You can enter the transcript below.",
      );
      setTranscriptionFailed(true);
      setStage("error");
      return;
    }
    if (submit === "1" && !autoSubmittedRef.current) {
      autoSubmittedRef.current = true;
      void runTranscription();
      return;
    }
    setStage("ready-to-submit");
  }, [
    aiStatus,
    draft,
    draftReady,
    editingTranscript,
    recoveryId,
    runTranscription,
    submit,
    transcriptionFailed,
  ]);

  const reviewManualTranscript = async () => {
    const review = prepareTranscriptReview(manualTranscript);
    if (!draft || !review || savingTranscript) return;
    setSavingTranscript(true);
    try {
      const saved = await patchDraft(
        {
          ...review,
          transcriptionState: "manual",
          detectedLanguage: storyLanguage(
            review.verbatimTranscript,
            draft.verbatimTranscript ? draft.detectedLanguage : "Original speech",
          ),
          ...(draft.verbatimTranscript
            ? { verbatimTranscript: draft.verbatimTranscript, corrected: true }
            : {}),
          englishTranslation: "",
        },
        (stored) => stored.recordedAt === draft.recordedAt,
      );
      if (!saved) throw new Error("Recording changed");
      setEditingTranscript(false);
      setShowVerbatim(true);
      setStage("review");
      setTranscriptionFailed(false);
    } catch {
      toast.error(
        "Could not save the transcript. Your recording and typed text are still available.",
      );
    } finally {
      setSavingTranscript(false);
    }
  };

  const handleReadAloud = () => {
    if (!draft?.summary) return;
    setIsSpeakingSummary(true);
    const clarifierSuffix = draft.clarifier ? ` ${draft.clarifier}` : "";
    speakGentleLine(
      `${draft.summary}${clarifierSuffix} Have I understood your memory correctly?`,
      () => setIsSpeakingSummary(false),
    );
  };

  const submitCorrection = async (opts: { text?: string; audioBlob?: Blob; mimeType?: string }) => {
    if (!draft?.verbatimTranscript) return;
    setIsApplyingCorrection(true);
    setErrorMessage(null);
    try {
      const correctionAudioBase64 = opts.audioBlob ? await blobToBase64(opts.audioBlob) : undefined;
      const res = await applyMemoryCorrectionFn({
        data: {
          verbatimTranscript: draft.verbatimTranscript,
          currentApprovedText: draft.approvedTranscript ?? draft.verbatimTranscript,
          languageHint: draft.detectedLanguage,
          segments: (draft.segments ?? []) as TranscriptSegment[],
          ...(opts.text?.trim() ? { correctionText: opts.text.trim() } : {}),
          ...(correctionAudioBase64 ? { correctionAudioBase64 } : {}),
          ...(opts.mimeType ? { correctionMimeType: opts.mimeType } : {}),
        },
      });
      if (!res.ok) {
        toast.error(res.message);
        return;
      }
      await patchDraft(
        {
          detectedLanguage: storyLanguage(res.data.approvedTranscript, draft.detectedLanguage),
          approvedTranscript: res.data.approvedTranscript,
          englishTranslation: res.data.englishTranslation,
          summary: res.data.summary,
          facts: res.data.facts,
          segments: res.data.segments,
          clarifier: null,
          corrected: true,
        },
        (stored) => stored.recordedAt === draft.recordedAt,
      );
      setCorrectionText("");
      toast.success(
        "Correction saved. Your original verbatim transcript and voice remain untouched.",
      );
    } catch {
      toast.error("Could not apply correction right now.");
    } finally {
      setIsApplyingCorrection(false);
    }
  };

  const toggleVoiceCorrection = async () => {
    if (isRecordingCorrection) {
      if (corrRecorderRef.current && corrRecorderRef.current.state !== "inactive") {
        corrRecorderRef.current.stop();
      }
      setIsRecordingCorrection(false);
      return;
    }
    if (
      typeof navigator === "undefined" ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === "undefined"
    ) {
      toast.error("Microphone unavailable. You can type your correction below.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      corrStreamRef.current = stream;
      const preferredMime = pickSupportedAudioMimeType();
      const recorder = preferredMime
        ? new MediaRecorder(stream, { mimeType: preferredMime })
        : new MediaRecorder(stream);
      corrChunksRef.current = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) corrChunksRef.current.push(e.data);
      };
      recorder.onstop = () => {
        corrStreamRef.current?.getTracks().forEach((t) => t.stop());
        corrStreamRef.current = null;
        const actualMime = normalizeAudioMimeType(
          recorder.mimeType || preferredMime || "audio/webm",
        );
        const blob = new Blob(corrChunksRef.current, { type: actualMime });
        corrChunksRef.current = [];
        if (blob.size > 0) {
          void submitCorrection({ audioBlob: blob, mimeType: actualMime });
        }
      };
      recorder.start(250);
      corrRecorderRef.current = recorder;
      setIsRecordingCorrection(true);
    } catch {
      toast.error("Could not access microphone for spoken correction. You can type it below.");
    }
  };

  const handleApproveAndCreate = async () => {
    if (!draft?.verbatimTranscript || activeGeneration.current) return;
    activeGeneration.current = true;
    stopSpeaking();
    setStage("planning-scenes");
    setErrorMessage(null);
    const storyId = storyJobId(draft.recordedAt);
    storyEvent("transcript_approved", storyId, Date.now(), "APPROVED", false, true);
    const open = async (id: string) => {
      await saveDraft(null).catch(() => {});
      await navigate({ to: "/processing", search: { story: id, prepare: "1" }, replace: true });
    };
    try {
      if (await loadPersonalStoryById(storyId)) {
        await open(storyId);
        return;
      }
      await openApprovedStorybook(draft, storyId, {
        save: persistPersonalStory,
        open,
        planInBackground: Boolean(aiStatus?.configured || aiStatus?.imageConfigured),
      });
    } catch {
      setErrorMessage("Could not save this storybook. Your recording is still available.");
      setStage("error");
    } finally {
      activeGeneration.current = false;
    }
  };

  const handleRetrySingleScene = async (sceneIndex: number, correctedDescription?: string) => {
    if (!createdStory || activeRetry.current) return;
    if (isIllustratingStory(createdStory.id)) {
      toast.info("Illustrations are still being worked on. Your story is ready to play.");
      return;
    }
    const scene = createdStory.scenes[sceneIndex];
    if (!scene || (!correctedDescription && (scene.imageStatus === "ready" || !scene.imagePrompt)))
      return;
    activeRetry.current = true;
    setRetryingSceneId(scene.id);
    try {
      const latest = await markManualStoryImage(createdStory.id, scene.id);
      if (!latest) {
        toast.info("An illustration is already in progress for this scene.");
        return;
      }
      const savedScene = latest.scenes.find((item) => item.id === scene.id);
      if (!savedScene) return;
      if (!correctedDescription && savedScene.imageStatus === "ready") {
        setCreatedStory(latest);
        return;
      }
      const imgRes = await generateSceneImageFn({
        data: {
          storyId: createdStory.id,
          storyTitle: createdStory.title,
          visualGuide: latest.visualGuide,
          scenePrompt: savedScene.imagePrompt || savedScene.caption.slice(0, 1200),
          sceneCaption: savedScene.caption.slice(0, 600),
          visualSpec: savedScene.visualSpec,
          groundedVisuals: latest.groundedVisuals,
          ...(latest.artBible ? { artBible: latest.artBible } : {}),
          ...(latest.characterBible ? { characterBible: latest.characterBible } : {}),
          imageCorrection: correctedDescription ?? savedScene.imageCorrection,
          sceneIndex,
          sceneCount: latest.scenes.length,
        },
      });
      recordIllustrationDiagnostics(latest.id, imgRes.diagnostics);
      if (imgRes.ok) {
        const imageBlob = base64ToBlob(imgRes.imageBase64, imgRes.mimeType);
        const patch: Partial<PersistedSceneRecord> = {
          imageStatus: "ready",
          imageBlob,
          imageMimeType: imgRes.mimeType,
          imageError: "",
          ...(correctedDescription ? { imageCorrection: correctedDescription } : {}),
        };
        await patchPersonalStoryScene(createdStory.id, scene.id, patch);
        setCreatedStory((prev) =>
          prev
            ? {
                ...prev,
                scenes: prev.scenes.map((s) => (s.id === scene.id ? { ...s, ...patch } : s)),
              }
            : prev,
        );
        setSceneEdit(null);
        toast.success(`Scene ${sceneIndex + 1} illustration ready.`);
      } else {
        if (savedScene.imageStatus !== "ready") {
          await patchPersonalStoryScene(createdStory.id, scene.id, {
            imageStatus: "failed",
            imageError: imgRes.message,
          });
        }
        const updated = await loadPersonalStoryById(createdStory.id);
        if (updated) setCreatedStory(updated);
        toast.error(imgRes.message);
      }
    } catch {
      toast.error("Could not retry this illustration. Your original story is still saved.");
    } finally {
      activeRetry.current = false;
      setRetryingSceneId(null);
    }
  };

  const handleSaveAudioOnlyStory = async () => {
    if (!draft || isSavingAudioOnly) return;
    setIsSavingAudioOnly(true);
    try {
      const transcript = draft.approvedTranscript ?? draft.verbatimTranscript ?? "";
      const language = storyLanguage(transcript, draft.detectedLanguage);
      const title = audioOnlyTitle.trim() || fallbackStoryTitle(transcript, language);
      const dur = draft.durationSec;
      const beats = splitLocalStoryBeats(transcript, dur);
      const slice = dur / beats.length;
      const storyId = `memory-${Date.now()}`;
      const newStory: PersistedPersonalStory = {
        id: storyId,
        title,
        storyteller: "Family Elder",
        language,
        era: "Personal Voice Recording",
        durationSec: draft.durationSec,
        summary: draft.summary ?? "Saved as a personal audio story without AI transcription.",
        tags: ["Personal Audio", language],
        createdAt: new Date().toISOString(),
        isFavorite: false,
        isShared: false,
        audioBlob: draft.audioBlob,
        audioMimeType: draft.mimeType,
        verbatimTranscript: draft.verbatimTranscript ?? "",
        approvedTranscript: draft.approvedTranscript ?? draft.verbatimTranscript ?? "",
        facts: draft.facts ?? [],
        visualGuide: "",
        scenes: beats.map((excerpt, idx) => {
          const startSec = idx * slice;
          const endSec = (idx + 1) * slice;
          const segments = draft.segments?.filter(
            (segment) => segment.startSec >= startSec && segment.startSec < endSec,
          );
          const fallback =
            excerpt || draft.summary || `Audio Story · Part ${idx + 1} of ${beats.length}`;
          return {
            id: `scene-${idx + 1}`,
            caption: segments?.map((segment) => segment.text).join(" ") || fallback,
            originalCaption: segments?.map((segment) => segment.originalText).join(" ") || fallback,
            startSec,
            endSec,
            imagePrompt: "",
            imageStatus: "fallback",
          };
        }),
      };
      await persistPersonalStory(newStory);
      await saveDraft(null);
      toast.success("Saved as a personal audio story.");
      void navigate({ to: "/stories/$storyId/play", params: { storyId } });
    } catch {
      toast.error("Could not save the audio story. Your draft is still available.");
    } finally {
      setIsSavingAudioOnly(false);
    }
  };

  const completedSteps =
    stage === "checking" || stage === "ready-to-submit" || stage === "transcribing"
      ? 0
      : stage === "review"
        ? 1
        : stage === "planning-scenes"
          ? 1
          : stage === "generating-images"
            ? 2
            : stage === "images-partial"
              ? 3
              : 0;

  const progressPct =
    stage === "transcribing"
      ? 28
      : stage === "review"
        ? 45
        : stage === "planning-scenes"
          ? 62
          : stage === "generating-images"
            ? 84
            : stage === "images-partial"
              ? 100
              : 12;

  return (
    <StorybookShell className="px-6 pt-8 pb-8">
      <main className="flex flex-1 flex-col items-center justify-start text-center">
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
          className="relative my-2 w-full max-w-[290px] overflow-hidden rounded-3xl"
        >
          <img
            src="/illustrations/storybook-cottage.png"
            alt="Open watercolor storybook with a glowing village cottage and sparrow"
            className="h-44 w-full object-cover mix-blend-multiply [mask-image:radial-gradient(ellipse_at_center,black_62%,transparent_96%)]"
          />
        </motion.div>

        {/* Checklist & progress bar */}
        <div className="w-full max-w-[300px] space-y-2 text-left">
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

          <div className="pt-1.5">
            <div className="h-2.5 w-full overflow-hidden rounded-full bg-parchment-deep">
              <motion.div
                initial={{ width: "12%" }}
                animate={{ width: `${progressPct}%` }}
                transition={{ duration: 0.5, ease: "easeOut" }}
                className="h-full rounded-full bg-sage"
              />
            </div>
          </div>
        </div>

        {draftReady && !draft && !createdStory && (
          <section className="storybook-card mt-5 w-full rounded-2xl p-4 text-left">
            <p className="font-serif text-lg font-semibold text-ink">No recorded memory yet</p>
            <p className="mt-1 text-xs text-muted-foreground">
              Record or upload a voice memory first, or explore the bundled sample story.
            </p>
            <div className="mt-3 flex flex-col gap-2">
              <Link
                to="/record"
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-full bg-sage px-4 text-sm font-medium text-primary-foreground hover:bg-forest"
              >
                <Mic className="h-4 w-4" />
                <span>Record a Memory</span>
              </Link>
              <Link
                to="/stories/$storyId/play"
                params={{ storyId: "paper-boats" }}
                className="storybook-pill inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-full px-4 text-xs font-medium text-forest"
              >
                <BookOpen className="h-3.5 w-3.5" />
                <span>Open Bundled Sample: The Paper Boats</span>
              </Link>
            </div>
          </section>
        )}

        {draftReady &&
          draft &&
          aiStatus &&
          !(aiStatus.transcriptionConfigured ?? aiStatus.configured) &&
          !createdStory &&
          !draft.verbatimTranscript && (
            <section
              aria-label="AI not configured"
              className="storybook-card mt-5 w-full rounded-2xl p-4 text-left"
            >
              <div className="flex items-center gap-2 text-terracotta">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span className="text-xs font-semibold tracking-wider uppercase">
                  AI not configured
                </span>
              </div>
              <p className="mt-2 font-serif text-base leading-relaxed text-ink">
                Your voice recording ({formatTimecode(draft.durationSec)}) is saved on this device.
                Automatic transcription isn’t available.
              </p>
              <p className="mt-1.5 text-xs text-muted-foreground">
                You can save your voice right now as a personal audio story, or try the separate
                bundled sample story.
              </p>

              <div className="mt-3 space-y-2">
                <input
                  type="text"
                  value={audioOnlyTitle}
                  onChange={(e) => setAudioOnlyTitle(e.target.value)}
                  placeholder="Optional title for your audio story"
                  className="w-full rounded-full border border-border bg-parchment px-3.5 py-2 text-xs text-ink placeholder:text-muted-foreground focus:ring-2 focus:ring-sage focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => void handleSaveAudioOnlyStory()}
                  disabled={isSavingAudioOnly}
                  className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-full bg-sage px-4 text-sm font-medium text-primary-foreground hover:bg-forest disabled:opacity-50"
                >
                  <span>{isSavingAudioOnly ? "Saving..." : "Save as Personal Audio Story"}</span>
                </button>
                <Link
                  to="/stories/$storyId/play"
                  params={{ storyId: "paper-boats" }}
                  className="storybook-pill inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-full px-4 text-xs font-medium text-forest"
                >
                  <BookOpen className="h-3.5 w-3.5" />
                  <span>Try Bundled Demo: The Paper Boats</span>
                </Link>
              </div>
            </section>
          )}

        {draftReady &&
          draft &&
          (aiStatus?.transcriptionConfigured ?? aiStatus?.configured) &&
          stage === "ready-to-submit" && (
            <section className="storybook-card mt-5 w-full rounded-2xl p-4 text-left">
              <p className="font-serif text-lg font-semibold text-ink">
                Saved recording ready ({formatTimecode(draft.durationSec)})
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                Your audio is stored locally and will only be sent for transcription when you tap
                below.
              </p>
              <button
                type="button"
                onClick={() => void runTranscription()}
                className="mt-3 inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-full bg-sage px-4 text-sm font-medium text-primary-foreground hover:bg-forest"
              >
                <Sparkles className="h-4 w-4" />
                <span>Transcribe & Review Memory</span>
              </button>
            </section>
          )}

        {(stage === "transcribing" ||
          stage === "planning-scenes" ||
          stage === "generating-images") && (
          <section role="status" className="storybook-card mt-5 w-full rounded-2xl p-4 text-left">
            <p className="font-serif text-lg font-semibold text-ink">
              {stage === "transcribing"
                ? slowTranscription
                  ? "This is taking a little longer. Your recording is saved."
                  : "Transcribing your words…"
                : stage === "planning-scenes"
                  ? "Shaping your story into scenes..."
                  : "Painting watercolor illustrations..."}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              {stage === "generating-images" && createdStory
                ? `${createdStory.scenes.filter((s) => s.imageStatus === "ready").length} of ${createdStory.scenes.length} scenes illustrated`
                : "Your original voice recording stays untouched as the family heirloom."}
            </p>
            {stage === "transcribing" && (
              <button
                type="button"
                onClick={useManualTranscription}
                className="mt-2 min-h-11 text-sm text-forest underline"
              >
                Enter transcript manually
              </button>
            )}
          </section>
        )}

        {stage === "error" && !transcriptionFailed && (
          <section role="alert" className="storybook-card mt-5 w-full rounded-2xl p-4 text-left">
            <div className="flex items-center gap-2 text-terracotta">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span className="text-xs font-semibold uppercase">Could not complete step</span>
            </div>
            <p className="mt-2 text-xs text-ink">{errorMessage ?? "Something went wrong."}</p>
            <div className="mt-3 flex flex-col gap-2">
              {draft && !recoveryId && (
                <button
                  type="button"
                  disabled={savingTranscript}
                  onClick={() =>
                    void (draft.verbatimTranscript ? handleApproveAndCreate() : runTranscription())
                  }
                  className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-full bg-sage px-4 text-xs font-medium text-primary-foreground hover:bg-forest"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>Try Again</span>
                </button>
              )}
              {draft?.verbatimTranscript && !recoveryId && (
                <button
                  type="button"
                  disabled={isSavingAudioOnly}
                  onClick={() => void handleSaveAudioOnlyStory()}
                  className="storybook-pill min-h-[42px] rounded-full px-4 text-xs font-medium text-forest"
                >
                  Save as Personal Audio Story
                </button>
              )}
              {recoveryId && (
                <Link to="/stories" className="text-center text-xs text-forest underline">
                  Open My Stories
                </Link>
              )}
              <Link
                to="/record"
                className="storybook-pill inline-flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-full px-4 text-xs font-medium text-forest"
              >
                <Mic className="h-3.5 w-3.5" />
                <span>Back to Record</span>
              </Link>
            </div>
          </section>
        )}

        {draft &&
          !recoveryId &&
          (editingTranscript ||
            (!draft.verbatimTranscript &&
              (transcriptionFailed ||
                (aiStatus && !(aiStatus.transcriptionConfigured ?? aiStatus.configured))))) && (
            <section
              className="storybook-card mt-5 w-full rounded-2xl p-4 text-left"
              aria-label="Manual transcription"
            >
              <p
                role={transcriptionFailed ? "status" : undefined}
                className="font-serif text-lg text-forest"
              >
                {editingTranscript
                  ? "Edit transcript"
                  : "We saved your recording, but couldn’t transcribe it automatically."}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                Your original recording is saved. Listen below, then type or use your device’s
                keyboard dictation to enter the spoken words.
              </p>
              {transcriptionNotice && (
                <p role="status" className="mt-2 text-sm text-forest">
                  {transcriptionNotice}
                </p>
              )}
              <audio
                className="mt-3 w-full"
                controls
                preload="metadata"
                src={draft.audioUrl}
                aria-label="Original recording"
              />
              <label className="mt-3 block text-xs text-forest" htmlFor="manual-transcript">
                Transcript
              </label>
              <textarea
                id="manual-transcript"
                value={manualTranscript}
                maxLength={MAX_TRANSCRIPT_LENGTH}
                onChange={(event) => setManualTranscript(event.target.value)}
                rows={5}
                className="mt-1 w-full rounded-xl border border-border bg-parchment p-3 text-sm text-ink"
              />
              <button
                type="button"
                disabled={!manualTranscript.trim() || savingTranscript}
                onClick={() => void reviewManualTranscript()}
                className="mt-2 w-full rounded-full bg-sage px-4 py-3 text-sm text-primary-foreground disabled:opacity-50"
              >
                Review transcript
              </button>
              {(transcriptionFailed || (editingTranscript && !draft.verbatimTranscript)) && (
                <div className="mt-3 flex flex-wrap gap-2 text-sm">
                  {canRetryTranscription && (
                    <button
                      type="button"
                      className="min-h-11 px-2 text-forest underline"
                      onClick={() => void runTranscription(true)}
                    >
                      Retry transcription
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={isSavingAudioOnly}
                    className="min-h-11 px-2 text-forest underline"
                    onClick={() => void handleSaveAudioOnlyStory()}
                  >
                    Save as an audio-only memory
                  </button>
                </div>
              )}
            </section>
          )}

        <AnimatePresence>
          {stage === "review" && !editingTranscript && draft?.summary && (
            <motion.section
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.35 }}
              aria-label="Spoken verification"
              className="storybook-card mt-5 w-full rounded-2xl p-4 text-left"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold tracking-wider uppercase text-forest">
                  Story language:{" "}
                  {storyLanguage(
                    draft.approvedTranscript ?? draft.verbatimTranscript ?? "",
                    draft.detectedLanguage,
                  )}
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
                “{draft.summary}”
              </p>

              {draft.facts && draft.facts.length > 0 && (
                <ul className="mt-2 space-y-1 text-xs text-muted-foreground">
                  {draft.facts.map((fact) => (
                    <li key={fact} className="flex items-start gap-1.5">
                      <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-sage" />
                      <span>{fact}</span>
                    </li>
                  ))}
                </ul>
              )}

              {draft.clarifier && (
                <div className="mt-2.5 rounded-xl border border-mustard/50 bg-parchment-deep/75 px-3 py-2 text-xs text-ink">
                  <span className="font-semibold text-forest">Quick question: </span>
                  {draft.clarifier}
                </div>
              )}

              <button
                type="button"
                onClick={() => setShowVerbatim((v) => !v)}
                className="mt-2.5 inline-flex items-center gap-1 text-xs font-medium text-forest hover:underline"
              >
                {showVerbatim ? (
                  <ChevronUp className="h-3.5 w-3.5" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5" />
                )}
                <span>{showVerbatim ? "Hide" : "View"} verbatim original transcript</span>
              </button>

              {showVerbatim && (
                <div className="mt-2 space-y-2 rounded-xl border border-border/70 bg-parchment/85 p-3 text-xs text-ink">
                  <div>
                    <p className="font-semibold text-muted-foreground">
                      Verbatim Original (untouched)
                    </p>
                    <p className="mt-0.5 leading-relaxed">{draft.verbatimTranscript}</p>
                  </div>
                  {draft.corrected && draft.approvedTranscript && (
                    <div className="border-t border-border/60 pt-2">
                      <p className="font-semibold text-forest">Approved Corrected Text</p>
                      <p className="mt-0.5 leading-relaxed">{draft.approvedTranscript}</p>
                    </div>
                  )}
                </div>
              )}

              <p className="mt-3 text-xs font-medium text-forest">
                Have I understood your memory correctly?
              </p>

              <div className="mt-2 flex items-center gap-1.5">
                <input
                  type="text"
                  value={correctionText}
                  onChange={(e) => setCorrectionText(e.target.value)}
                  placeholder="Type a correction or answer..."
                  disabled={isApplyingCorrection}
                  className="min-w-0 flex-1 rounded-full border border-border bg-parchment px-3.5 py-2 text-xs text-ink placeholder:text-muted-foreground focus:ring-2 focus:ring-sage focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => void toggleVoiceCorrection()}
                  disabled={isApplyingCorrection}
                  aria-label={
                    isRecordingCorrection ? "Stop voice correction" : "Record voice correction"
                  }
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full border transition-colors ${
                    isRecordingCorrection
                      ? "border-terracotta bg-terracotta text-primary-foreground"
                      : "border-border bg-parchment text-forest hover:bg-parchment-deep"
                  }`}
                >
                  {isRecordingCorrection ? (
                    <Square className="h-3.5 w-3.5 fill-current" />
                  ) : (
                    <Mic className="h-4 w-4" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => void submitCorrection({ text: correctionText })}
                  disabled={isApplyingCorrection || !correctionText.trim()}
                  aria-label="Apply typed correction"
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-forest text-primary-foreground disabled:opacity-40"
                >
                  <Send className="h-3.5 w-3.5" />
                </button>
              </div>

              <div className="mt-3 flex flex-col gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setManualTranscript(draft.approvedTranscript ?? draft.verbatimTranscript ?? "");
                    setEditingTranscript(true);
                  }}
                  className="storybook-pill min-h-[42px] rounded-full px-4 text-xs font-medium text-forest"
                >
                  Edit transcript
                </button>
                <button
                  type="button"
                  onClick={() => void handleApproveAndCreate()}
                  disabled={isApplyingCorrection || isRecordingCorrection}
                  className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-full bg-sage px-4 text-sm font-medium text-primary-foreground transition-colors hover:bg-forest disabled:opacity-50"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  <span>Approve and Open Storybook</span>
                </button>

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

        {stage === "images-partial" && createdStory && (
          <section className="storybook-card mt-5 w-full rounded-2xl p-4 text-left">
            <p className="font-serif text-lg font-semibold text-ink">
              “{createdStory.title}” saved
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              Retry an unfinished illustration or describe what a scene should show.
            </p>

            <div className="mt-3 space-y-2">
              {createdStory.scenes.map((scene, idx) => (
                <div
                  key={scene.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border/70 bg-parchment/80 px-3 py-2 text-xs"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium text-ink">
                      Scene {idx + 1}: {scene.caption}
                    </p>
                    <p className="text-[11px] text-muted-foreground">
                      {scene.imageStatus === "ready"
                        ? "Illustration ready"
                        : scene.imageError ||
                          (isIllustratingStory(createdStory.id)
                            ? "Painting in progress · audio story available"
                            : "Illustration unfinished · audio story available")}
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-col gap-1">
                    {scene.imageStatus !== "ready" && scene.imagePrompt && (
                      <button
                        type="button"
                        onClick={() => void handleRetrySingleScene(idx)}
                        disabled={retryingSceneId !== null}
                        className="inline-flex items-center gap-1 rounded-full bg-forest px-3 py-1 text-[11px] font-medium text-primary-foreground disabled:opacity-45"
                      >
                        <RefreshCw
                          className={`h-3 w-3 ${retryingSceneId === scene.id ? "animate-spin" : ""}`}
                        />
                        Retry
                      </button>
                    )}
                    {(scene.imagePrompt || scene.imageStatus === "failed") && (
                      <button
                        type="button"
                        disabled={retryingSceneId !== null}
                        onClick={() =>
                          setSceneEdit({
                            id: scene.id,
                            description: (
                              scene.imageCorrection ??
                              (createdStory.groundedVisuals && scene.visualSpec
                                ? [
                                    scene.visualSpec.cast,
                                    scene.visualSpec.action,
                                    scene.visualSpec.objects.join(", "),
                                    scene.visualSpec.setting,
                                  ]
                                    .filter(Boolean)
                                    .join(". ")
                                : scene.caption)
                            ).slice(0, 600),
                          })
                        }
                        className="px-2 py-1 text-forest underline disabled:opacity-45"
                      >
                        Edit illustration
                      </button>
                    )}
                  </div>
                  {sceneEdit?.id === scene.id && (
                    <form
                      className="w-full space-y-2"
                      onSubmit={(event) => {
                        event.preventDefault();
                        const description = sceneEdit.description.trim();
                        if (description) void handleRetrySingleScene(idx, description);
                      }}
                    >
                      <label className="block text-forest" htmlFor={`scene-visual-${idx}`}>
                        What should scene {idx + 1} show?
                      </label>
                      <textarea
                        id={`scene-visual-${idx}`}
                        rows={4}
                        maxLength={600}
                        value={sceneEdit.description}
                        disabled={retryingSceneId !== null}
                        onChange={(event) =>
                          setSceneEdit({ id: scene.id, description: event.target.value })
                        }
                        className="w-full rounded-xl border border-border bg-parchment p-2 text-ink"
                      />
                      <button
                        type="submit"
                        disabled={!sceneEdit.description.trim() || retryingSceneId !== null}
                        className="rounded-full bg-forest px-3 py-1.5 text-primary-foreground disabled:opacity-45"
                      >
                        {retryingSceneId === scene.id ? "Generating…" : "Regenerate this scene"}
                      </button>
                    </form>
                  )}
                </div>
              ))}
            </div>

            <button
              type="button"
              onClick={() =>
                void navigate({
                  to: "/stories/$storyId/play",
                  params: { storyId: createdStory.id },
                })
              }
              className="mt-3 inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-full bg-sage px-4 text-sm font-medium text-primary-foreground hover:bg-forest"
            >
              <span>
                {createdStory.scenes.every((scene) => scene.imageStatus === "ready")
                  ? "Open Story Player"
                  : "Open Story Player (Audio-Story Fallback)"}
              </span>
            </button>
          </section>
        )}
      </main>
    </StorybookShell>
  );
}
