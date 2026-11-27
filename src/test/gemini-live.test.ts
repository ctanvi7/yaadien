// @vitest-environment node
import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { probeGeminiText, readGeminiConfig, runTranscribeMemory } from "@/lib/gemini.server";

const config = readGeminiConfig();
const enabled = process.env["RUN_LIVE_GEMINI"] === "1";

describe.skipIf(!enabled)("live Gemini diagnostics", () => {
  it("accepts a minimal text request with the configured transcription model", async () => {
    expect(config.apiKey, "Set GEMINI_API_KEY on the server").toBeTruthy();
    expect(await probeGeminiText(config)).toBe(true);
  }, 320_000);

  it.each([
    ["short WAV", "GEMINI_PROBE_WAV", "audio/wav"],
    ["short browser recording", "GEMINI_PROBE_BROWSER_AUDIO", "audio/webm"],
  ])(
    "transcribes %s using Yaadein's request path",
    async (_label, envVar, mimeType) => {
      const path = process.env[envVar];
      if (!path || !config.apiKey)
        throw new Error(`Set ${envVar} and GEMINI_API_KEY to run this probe.`);
      const bytes = await readFile(path);
      if (bytes.length > 512 * 1024) throw new Error("Use a non-private 3–5 second probe clip.");
      const result = await runTranscribeMemory(
        {
          audioBase64: bytes.toString("base64"),
          mimeType,
          durationSec: 4,
          languageHint: "English",
        },
        { ...config, sttUrl: undefined },
      );
      if (!result.ok)
        throw new Error(`Live probe failed: ${result.code}. See sanitized server diagnostics.`);
      expect(result.data.verbatimTranscript.length).toBeGreaterThan(0);
    },
    320_000,
  );
});
