import { storyEvent } from "./story-events";
import type { SceneImageResult } from "./gemini-types";

export const CLOUDFLARE_IMAGE_MODEL = "@cf/black-forest-labs/flux-1-schnell";

interface CloudflareImageConfig {
  accountId: string;
  apiToken: string;
  timeoutMs: number;
  steps?: number;
  job?: string | undefined;
  page?: number | undefined;
}

export function parseCloudflareImageSteps(value: string | undefined): number {
  const steps = Number(value);
  return Number.isInteger(steps) && steps >= 4 && steps <= 8 ? steps : 4;
}

export async function runCloudflareImage(
  config: CloudflareImageConfig,
  prompt: string,
  fetchImpl: typeof fetch = fetch,
): Promise<SceneImageResult> {
  if (!/^[a-f0-9]{32}$/i.test(config.accountId) || !config.apiToken) {
    return {
      ok: false,
      code: "AI_NOT_CONFIGURED",
      message: "Cloudflare illustrations are not configured on this server.",
    };
  }
  const steps = parseCloudflareImageSteps(String(config.steps ?? 4));
  const started = Date.now();
  let httpStatus: number | null = null;
  let providerCodes: number[] = [];
  let outcome = "invalid-image";
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), config.timeoutMs);
  try {
    storyEvent("cloudflare_dispatch", config.job ?? "", started, "DISPATCHED", true, true, config.page);
    const response = await fetchImpl(
      `https://api.cloudflare.com/client/v4/accounts/${config.accountId}/ai/run/${CLOUDFLARE_IMAGE_MODEL}`,
      {
        method: "POST",
        headers: { Authorization: `Bearer ${config.apiToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({ prompt, steps }),
        signal: controller.signal,
        redirect: "error",
      },
    );
    httpStatus = response.status;
    const payload = (await response.json().catch(() => null)) as {
      success?: boolean;
      result?: { image?: unknown };
      errors?: { code?: number }[];
    } | null;
    if (Array.isArray(payload?.errors)) {
      providerCodes = payload.errors
        .flatMap((error) =>
          typeof error?.code === "number" && Number.isSafeInteger(error.code) ? [error.code] : [],
        )
        .slice(0, 5);
    }
    if (controller.signal.aborted) throw new Error("Image request timed out");
    if (response.status === 429) {
      outcome =
        providerCodes.includes(3036) || providerCodes.includes(4006)
          ? "daily-quota"
          : "rate-limited";
      if (outcome === "daily-quota") {
        return {
          ok: false,
          code: "IMAGE_QUOTA_EXHAUSTED",
          retryAfterMs: 86_400_000 - (Date.now() % 86_400_000),
          message:
            "Cloudflare’s daily illustration allocation is used up. Your story is still ready to play.",
        };
      }
      const now = Date.now();
      const header = response.headers.get("retry-after");
      const delay =
        header && /^\d+$/.test(header.trim())
          ? Number(header) * 1000
          : Date.parse(header ?? "") - now;
      return {
        ok: false,
        code: "IMAGE_RATE_LIMITED",
        retryAfterMs: Number.isFinite(delay) ? Math.max(1000, delay) : 60_000,
        message:
          "Cloudflare is rate limiting illustrations. Your story is ready to play. Retry this scene later.",
      };
    }
    if (!response.ok || payload?.success !== true) {
      outcome = "provider-error";
      return {
        ok: false,
        code: "IMAGE_GENERATION_FAILED",
        message: `Cloudflare could not generate this illustration (HTTP ${response.status}).`,
      };
    }
    const image = payload.result?.image;
    if (
      typeof image !== "string" ||
      image.length > 16 * 1024 * 1024 ||
      image.length % 4 !== 0 ||
      !/^[A-Za-z0-9+/]+={0,2}$/.test(image)
    ) {
      return {
        ok: false,
        code: "IMAGE_GENERATION_FAILED",
        message: "Cloudflare returned an invalid illustration.",
      };
    }
    const bytes = atob(image.slice(0, 16));
    const mimeType = bytes.startsWith("\xff\xd8\xff")
      ? "image/jpeg"
      : bytes.startsWith("\x89PNG\r\n\x1a\n")
        ? "image/png"
        : bytes.startsWith("RIFF") && bytes.slice(8) === "WEBP"
          ? "image/webp"
          : null;
    if (!mimeType) {
      return {
        ok: false,
        code: "IMAGE_GENERATION_FAILED",
        message: "Cloudflare returned an unsupported illustration format.",
      };
    }
    outcome = "success";
    return { ok: true, mimeType, imageBase64: image };
  } catch {
    outcome = controller.signal.aborted ? "timeout" : "network-error";
    return {
      ok: false,
      code: controller.signal.aborted ? "UPSTREAM_TIMEOUT" : "IMAGE_GENERATION_FAILED",
      message: controller.signal.aborted
        ? "Cloudflare illustration generation timed out."
        : "Could not reach Cloudflare for this illustration.",
    };
  } finally {
    clearTimeout(timer);
    storyEvent("cloudflare_result", config.job ?? "", started, outcome, true, outcome === "success", config.page);
    const diagnostic = {
      model: CLOUDFLARE_IMAGE_MODEL,
      steps,
      durationMs: Date.now() - started,
      httpStatus,
      providerCodes,
      outcome,
    };
    if (outcome === "success") console.info("[yaadein:cloudflare-image]", diagnostic);
    else console.warn("[yaadein:cloudflare-image]", diagnostic);
  }
}
