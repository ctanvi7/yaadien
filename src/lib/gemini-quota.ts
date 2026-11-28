export function readQuotaResponse(payload: unknown, retryAfter: string | null, now = Date.now()) {
  const error = (payload as { error?: { message?: string; details?: unknown[] } } | null)?.error;
  const headerMs =
    retryAfter === null
      ? 0
      : /^\d+$/.test(retryAfter.trim())
        ? Number(retryAfter) * 1000
        : Math.max(0, Date.parse(retryAfter) - now) || 0;
  const details = Array.isArray(error?.details) ? error.details : [];
  let retryAfterMs = headerMs;
  let exhausted = false;
  for (const detail of details) {
    if (!detail || typeof detail !== "object") continue;
    const info = detail as { "@type"?: string; retryDelay?: string; violations?: unknown[] };
    if (
      info["@type"] === "type.googleapis.com/google.rpc.RetryInfo" &&
      typeof info.retryDelay === "string" &&
      /^\d+(\.\d+)?s$/.test(info.retryDelay)
    ) {
      retryAfterMs = Math.max(retryAfterMs, Math.ceil(Number(info.retryDelay.slice(0, -1)) * 1000));
    }
    if (
      info["@type"] !== "type.googleapis.com/google.rpc.QuotaFailure" ||
      !Array.isArray(info.violations)
    )
      continue;
    for (const item of info.violations) {
      if (!item || typeof item !== "object") continue;
      const violation = item as {
        quotaId?: string;
        quotaMetric?: string;
        quotaValue?: string | number;
      };
      exhausted ||=
        violation.quotaValue === 0 ||
        violation.quotaValue === "0" ||
        /per[_\s-]?(day|month)|daily|monthly/i.test(
          `${violation.quotaId ?? ""} ${violation.quotaMetric ?? ""}`,
        );
    }
  }
  // Some Gemini responses expose the configured zero limit only in their message.
  if (typeof error?.message === "string")
    exhausted ||= /\blimit\s*:\s*0(?![\d.])/i.test(error.message);
  return { exhausted, retryAfterMs };
}
