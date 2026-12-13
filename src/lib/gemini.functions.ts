import { MAX_STORY_SCENES } from "./story-limits";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import {
  MAX_AUDIO_BASE64_CHARS,
  sceneVisualSpecSchema,
  storyArtBibleSchema,
  storyCharacterSchema,
  transcriptSegmentSchema,
} from "./gemini-types";

const transcribeInputSchema = z.object({
  audioBase64: z.string().min(1).max(MAX_AUDIO_BASE64_CHARS),
  mimeType: z.string().min(3).max(100),
  durationSec: z.number().min(0.1).max(1800),
  languageHint: z.string().min(1).max(60).optional(),
});

const correctionInputSchema = z
  .object({
    verbatimTranscript: z.string().min(1).max(20000),
    currentApprovedText: z.string().min(1).max(20000),
    correctionText: z.string().max(4000).optional(),
    correctionAudioBase64: z.string().max(MAX_AUDIO_BASE64_CHARS).optional(),
    correctionMimeType: z.string().max(100).optional(),
    languageHint: z.string().min(1).max(60),
    segments: z.array(transcriptSegmentSchema).max(40).default([]),
  })
  .refine(
    (v) => Boolean(v.correctionText?.trim()) || Boolean(v.correctionAudioBase64?.trim()),
    "Provide either a typed or spoken correction.",
  );

const scenePlanInputSchema = z.object({
  approvedTranscript: z.string().min(1).max(20000),
  verbatimTranscript: z.string().min(1).max(20000),
  summary: z.string().min(1).max(2000),
  facts: z.array(z.string().min(1).max(300)).max(12),
  segments: z.array(transcriptSegmentSchema).max(40).default([]),
  durationSec: z.number().min(0.1).max(1800),
  detectedLanguage: z.string().min(1).max(60),
  storyteller: z.string().min(1).max(80).default("Family Elder"),
});

const sceneImageInputSchema = z.object({
  storyId: z.string().min(1).max(120).optional(),
  storyTitle: z.string().min(1).max(120),
  visualGuide: z.string().min(1).max(1500),
  scenePrompt: z.string().min(1).max(1200),
  sceneCaption: z.string().min(1).max(600).optional(),
  sceneIndex: z
    .number()
    .int()
    .min(0)
    .max(MAX_STORY_SCENES - 1),
  // Image retries can target older books below the new generation minimum.
  sceneCount: z.number().int().positive().max(MAX_STORY_SCENES),
  visualSpec: sceneVisualSpecSchema.optional(),
  artBible: storyArtBibleSchema.optional(),
  characterBible: z.array(storyCharacterSchema).max(12).optional(),
  imageCorrection: z.string().trim().min(1).max(600).optional(),
  groundedVisuals: z.boolean().optional(),
});

export const getAiStatusFn = createServerFn({ method: "GET" }).handler(async () => {
  const { getGeminiStatus } = await import("./gemini.server");
  return getGeminiStatus();
});

export const transcribeMemoryFn = createServerFn({ method: "POST" })
  .inputValidator((input) => transcribeInputSchema.parse(input))
  .handler(async ({ data }) => {
    const { runTranscribeMemory } = await import("./gemini.server");
    return runTranscribeMemory(data);
  });

export const applyMemoryCorrectionFn = createServerFn({ method: "POST" })
  .inputValidator((input) => correctionInputSchema.parse(input))
  .handler(async ({ data }) => {
    const { runApplyCorrection } = await import("./gemini.server");
    return runApplyCorrection({
      verbatimTranscript: data.verbatimTranscript,
      currentApprovedText: data.currentApprovedText,
      languageHint: data.languageHint,
      segments: data.segments,
      ...(data.correctionText ? { correctionText: data.correctionText } : {}),
      ...(data.correctionAudioBase64 ? { correctionAudioBase64: data.correctionAudioBase64 } : {}),
      ...(data.correctionMimeType ? { correctionMimeType: data.correctionMimeType } : {}),
    });
  });

export const generateStoryScenesFn = createServerFn({ method: "POST" })
  .inputValidator((input) => scenePlanInputSchema.parse(input))
  .handler(async ({ data }) => {
    const { runGenerateStoryScenes } = await import("./gemini.server");
    return runGenerateStoryScenes(data);
  });

export const generateSceneImageFn = createServerFn({ method: "POST" })
  .inputValidator((input) => sceneImageInputSchema.parse(input))
  .handler(async ({ data }) => {
    const { runGenerateSceneImage } = await import("./gemini.server");
    const { storyId, ...scene } = data;
    return runGenerateSceneImage({ ...scene, ...(storyId ? { storyId } : {}) });
  });
