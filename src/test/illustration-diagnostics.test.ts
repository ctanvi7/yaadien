import { expect, it } from "vitest";
import {
  formatIllustrationDiagnostics,
  redactIllustrationDiagnostics,
} from "@/lib/illustration-diagnostics";

it("copies all reported page slots and strips known credentials or audio if echoed in a reason", () => {
  const report = redactIllustrationDiagnostics(
    {
      sceneIndex: 2,
      provider: "cloudflare",
      steps: 4,
      visionEnabled: true,
      specification: null,
      castGuide: "",
      visibleCast: "",
      action: "",
      objects: [],
      setting: "",
      framing: "",
      prompts: [],
      reviews: [
        {
          result: "Unavailable",
          reason: "Bearer abc123 and private-token data:audio/wav;base64,AAAA",
        },
      ],
      repair: { attempted: false, reason: "Unavailable" },
    },
    ["private-token"],
  );
  const text = formatIllustrationDiagnostics([report]);
  expect(JSON.parse(text).scenes).toHaveLength(3);
  expect(JSON.parse(text).scenes[2].steps).toBe(4);
  expect(text).not.toMatch(/abc123|private-token|AAAA/);
});
