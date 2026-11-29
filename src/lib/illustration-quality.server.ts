import { z } from "zod";
import type { AiErrorResult, SceneImageResult } from "./gemini-types";

const checks = ["characters", "action", "objects", "setting", "composition", "appearance"] as const;

export const illustrationReviewSchema = z.object({
  characters: z.boolean(),
  action: z.boolean(),
  objects: z.boolean(),
  setting: z.boolean(),
  composition: z.boolean(),
  appearance: z.boolean().default(true),
  clearFailure: z.boolean(),
  reason: z.string().min(1).max(180),
});
export const illustrationReviewResponseSchema = {
  type: "object",
  properties: {
    ...Object.fromEntries([...checks, "clearFailure"].map((field) => [field, { type: "boolean" }])),
    reason: { type: "string" },
  },
  required: [...checks, "clearFailure", "reason"],
};

type Review = z.infer<typeof illustrationReviewSchema>;
type Illustration = Extract<SceneImageResult, { ok: true }>;

export async function improveIllustration(
  original: Illustration,
  options: {
    review: (image: Illustration, timeoutMs: number) => Promise<Review | null>;
    repair: (timeoutMs: number) => Promise<SceneImageResult>;
    canRepair: () => boolean;
    onRepairFailure: (result: AiErrorResult) => void;
    onRepairDecision?: (attempted: boolean, reason: string) => void;
  },
): Promise<Illustration> {
  const deadline = Date.now() + 20_000;
  try {
    const first = await options.review(original, 4000);
    if (!first?.clearFailure || checks.every((field) => first[field])) {
      options.onRepairDecision?.(
        false,
        first ? "No clear mismatch found." : "Initial review unavailable.",
      );
      return original;
    }
    if (!options.canRepair()) {
      options.onRepairDecision?.(false, "Quota or cooldown prevented repair.");
      return original;
    }
    const repairBudget = Math.min(10_000, deadline - Date.now() - 4000);
    if (repairBudget < 5000) {
      options.onRepairDecision?.(false, "Insufficient time for repair.");
      return original;
    }
    options.onRepairDecision?.(
      true,
      `Clear mismatch in: ${checks.filter((field) => !first[field]).join(", ")}.`,
    );

    const replacement = await options.repair(repairBudget);
    if (!replacement.ok) {
      options.onRepairFailure(replacement);
      return original;
    }
    const remaining = Math.min(4000, deadline - Date.now());
    if (remaining < 1000) return original;
    const second = await options.review(replacement, remaining);
    if (!second || checks.some((field) => first[field] && !second[field])) return original;
    return checks.some((field) => !first[field] && second[field]) ? replacement : original;
  } catch {
    return original;
  }
}
