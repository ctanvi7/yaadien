import { MIN_STORY_SCENES, MAX_STORY_SCENES } from "./story-limits";
import type { IllustrationDiagnostics } from "./illustration-diagnostics";
import { z } from "zod";

export type AiErrorCode =
  | "AI_NOT_CONFIGURED"
  | "PAYLOAD_TOO_LARGE"
  | "INVALID_AUDIO"
  | "INVALID_INPUT"
  | "TRANSCRIPTION_ACCESS_DENIED"
  | "TRANSCRIPTION_MODEL_UNAVAILABLE"
  | "TRANSCRIPTION_REJECTED"
  | "TRANSCRIPTION_UNAVAILABLE"
  | "TRANSCRIPTION_RATE_LIMITED"
  | "UPSTREAM_TIMEOUT"
  | "UPSTREAM_ERROR"
  | "INVALID_RESPONSE"
  | "IMAGE_GENERATION_FAILED"
  | "IMAGE_QUOTA_EXHAUSTED"
  | "IMAGE_RATE_LIMITED"
  | "IMAGE_BUSY";

export type PlanningFailure =
  | "not-configured"
  | "client-deadline"
  | "transport"
  | "provider-timeout"
  | "provider-error"
  | "provider-quota"
  | "request-rejected"
  | "malformed-json"
  | "payload-shape"
  | "grounding";

export interface PlanningRequestTiming {
  model: string;
  configuredTimeoutMs: number;
  durationMs: number;
  attempts: number;
  retried: boolean;
  outcome: "success" | "timeout" | "http-error" | "network-error" | "invalid-response" | "not-sent";
  httpStatus: number | null;
  responseHeadersMs: number | null;
}

export type PlanningDiagnostic = (
  | { outcome: "structured" }
  | { outcome: "fallback"; category: PlanningFailure; localVisualPages: number }
) & { request?: PlanningRequestTiming };

export interface AiErrorResult {
  partialTranscript?: string;
  ok: false;
  code: AiErrorCode;
  message: string;
  retryAfterMs?: number;
  planningFailure?: PlanningFailure;
  providerOutcomeUncertain?: boolean;
}

export interface AiStatusResult {
  configured: boolean;
  transcriptionConfigured?: boolean;
  transcriptionModel?: string;
  transcriptionClientTimeoutMs?: number;
  textModel: string;
  imageModel: string;
  imageConfigured?: boolean;
  illustrationDebug?: boolean;
}

export const transcriptSegmentSchema = z.object({
  startSec: z.number().min(0),
  endSec: z.number().min(0),
  text: z.string().min(1),
  originalText: z.string().min(1),
});

export type TranscriptSegment = z.infer<typeof transcriptSegmentSchema>;

export const transcriptionPayloadSchema = z.object({
  detectedLanguage: z.string().min(1).max(60).default("Original speech"),
  verbatimTranscript: z.string().trim().min(1).max(20000),
  englishTranslation: z.string().max(20000).default(""),
  summary: z.string().max(2000).default(""),
  facts: z.array(z.string().min(1).max(300)).max(12).default([]),
  clarifier: z.string().min(1).max(400).nullable().default(null),
  segments: z.array(transcriptSegmentSchema).max(40).default([]),
});

export type TranscriptionPayload = z.infer<typeof transcriptionPayloadSchema>;

export type TranscribeResult = { ok: true; data: TranscriptionPayload } | AiErrorResult;

export const correctionPayloadSchema = z.object({
  approvedTranscript: z.string().min(1).max(20000),
  englishTranslation: z.string().min(1).max(20000),
  summary: z.string().min(1).max(2000),
  facts: z.array(z.string().min(1).max(300)).max(12),
  correctionTranscript: z.string().max(5000).optional(),
  segments: z.array(transcriptSegmentSchema).max(40).default([]),
});

export type CorrectionPayload = z.infer<typeof correctionPayloadSchema>;

export type CorrectionResult = { ok: true; data: CorrectionPayload } | AiErrorResult;

export const storyArtBibleSchema = z.object({
  styleName: z.string().max(100),
  mediumDescription: z.string().max(100),
  paperTexture: z.string().max(100),
  brushBehavior: z.string().max(100),
  lineworkStyle: z.string().max(100),
  lightingStyle: z.string().max(100),
  paletteDirection: z.string().max(100),
  faceStyle: z.string().max(100),
  backgroundStyle: z.string().max(100),
  compositionStyle: z.string().max(100),
  moodKeywords: z.string().max(100),
  qualityKeywords: z.string().max(100),
  negativeStyleKeywords: z.string().max(230),
});
export type StoryArtBible = z.infer<typeof storyArtBibleSchema>;

export const sceneVisualSpecSchema = z.object({
  cast: z.string().trim().min(1).max(300),
  action: z.string().trim().min(1).max(280),
  objects: z.array(z.string().trim().min(1).max(70)).max(6),
  setting: z.string().trim().max(180),
  atmosphere: z.string().trim().max(140),
  continuity: z.string().trim().max(180),
  characterCount: z.number().int().min(0).nullable().optional(),
  visibleCharacterIds: z.array(z.string().min(1).max(30)).max(12).optional(),
  framing: z.string().trim().max(140).optional(),
  sourceQuote: z.string().trim().min(1).max(400).optional(),
  objectQuotes: z.array(z.string().trim().min(1).max(180)).max(3).optional(),
  castGuide: z.string().max(600).optional(),
  mood: z.string().trim().max(90).optional(),
  colorHints: z.string().trim().max(110).optional(),
  mustKeepVisible: z.string().trim().max(110).optional(),
  mustAvoid: z.string().trim().max(110).optional(),
  appearanceFocus: z.string().max(220).optional(),
});

export type SceneVisualSpec = z.infer<typeof sceneVisualSpecSchema>;

export const generatedSceneSchema = z.object({
  id: z.string().min(1).max(64),
  caption: z.string().min(1).max(600),
  originalCaption: z.string().min(1).max(600),
  startSec: z.number().min(0),
  endSec: z.number().min(0),
  imagePrompt: z.string().min(1).max(1200),
  visualSpec: sceneVisualSpecSchema.optional(),
});

export type GeneratedScene = z.infer<typeof generatedSceneSchema>;

export const storyCharacterSchema = z.object({
  id: z.string().min(1).max(30),
  description: z.string().trim().min(1).max(140),
  ageGroup: z.string().trim().max(60).optional(),
  gender: z.string().trim().max(60).optional(),
  hair: z.string().trim().max(100).optional(),
  clothing: z.string().trim().max(100).optional(),
  identityCues: z.string().trim().max(100).optional(),
});
export type StoryCharacter = z.infer<typeof storyCharacterSchema>;

export const scenePlanPayloadSchema = z.object({
  title: z.string().min(1).max(120),
  era: z.string().min(1).max(80),
  tags: z.array(z.string().min(1).max(40)).min(1).max(5),
  visualGuide: z.string().min(1).max(1500),
  characters: z
    .array(
      storyCharacterSchema.extend({
        sourceQuote: z.string().trim().min(1).max(300),
      }),
    )
    .max(12)
    .optional(),
  scenes: z.array(generatedSceneSchema).min(MIN_STORY_SCENES).max(MAX_STORY_SCENES),
});

// Provider output can omit the duplicate prompt. The existing renderer uses
// the grounded visual spec, and saved stories still carry an imagePrompt.
export const providerScenePlanPayloadSchema = scenePlanPayloadSchema.extend({
  scenes: z
    .array(
      generatedSceneSchema
        .extend({ imagePrompt: generatedSceneSchema.shape.imagePrompt.optional() })
        .transform((scene) => ({
          ...scene,
          imagePrompt: scene.imagePrompt ?? scene.visualSpec?.action ?? "",
        })),
    )
    .min(MIN_STORY_SCENES)
    .max(MAX_STORY_SCENES),
});

export type ScenePlanPayload = z.infer<typeof scenePlanPayloadSchema>;

export type ScenePlanResult = ({ ok: true; data: ScenePlanPayload } | AiErrorResult) & {
  planningRequest?: PlanningRequestTiming;
};

export type SceneImageResult = (
  { ok: true; mimeType: string; imageBase64: string } | AiErrorResult
) & { diagnostics?: IllustrationDiagnostics };

export const MAX_AUDIO_BYTES = 12 * 1024 * 1024;
export const MAX_AUDIO_BASE64_CHARS = Math.ceil((MAX_AUDIO_BYTES * 4) / 3) + 64;

export function normalizeSceneTimings(
  scenes: GeneratedScene[],
  totalDurationSec: number,
): GeneratedScene[] {
  const safeTotal =
    Number.isFinite(totalDurationSec) && totalDurationSec > 0 ? totalDurationSec : 16;
  const count = scenes.length;
  if (count === 0) return [];

  const validAnchors = scenes.every(
    (s, idx) =>
      Number.isFinite(s.startSec) &&
      Number.isFinite(s.endSec) &&
      s.startSec >= 0 &&
      s.endSec > s.startSec &&
      s.startSec < safeTotal &&
      s.endSec <= safeTotal + 1 &&
      (idx === 0 || s.startSec > (scenes[idx - 1]?.startSec ?? 0)),
  );

  if (validAnchors) {
    return scenes.map((scene, idx) => {
      const startSec = idx === 0 ? 0 : scene.startSec;
      const endSec = scenes[idx + 1]?.startSec ?? safeTotal;
      return {
        ...scene,
        startSec,
        endSec,
      };
    });
  }

  const slice = safeTotal / count;
  return scenes.map((scene, idx) => ({
    ...scene,
    startSec: Number((idx * slice).toFixed(2)),
    endSec: Number((idx === count - 1 ? safeTotal : (idx + 1) * slice).toFixed(2)),
  }));
}
