import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { Route } from "@/routes/record";
import { measureAudioDuration } from "@/lib/audio-utils";
import { AUTO_LANGUAGE } from "@/lib/story-language";

const { navigate, saveDraft } = vi.hoisted(() => ({ navigate: vi.fn(), saveDraft: vi.fn() }));
vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: unknown) => ({ options }),
  Link: ({ children }: { children: React.ReactNode }) => <a>{children}</a>,
  useNavigate: () => navigate,
}));
vi.mock("@/lib/audio-engine", () => ({ stopSpeaking: vi.fn(), playWarmChime: vi.fn() }));
vi.mock("@/lib/storybook-store", () => ({
  useStorybook: () => ({ settings: { selectedInputLanguage: AUTO_LANGUAGE }, saveDraft }),
}));
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});
function audioMetadata(duration: number) {
  vi.stubGlobal(
    "URL",
    class extends URL {
      static override createObjectURL() {
        return "blob:voice";
      }
      static override revokeObjectURL() {}
    },
  );
  vi.stubGlobal(
    "Audio",
    class {
      duration = duration;
      onloadedmetadata?: () => void;
      set src(url: string) {
        if (url) this.onloadedmetadata?.();
      }
    },
  );
}
it.each([NaN, Infinity, 0])("uses the capture clock for invalid metadata %s", async (value) => {
  vi.useFakeTimers();
  audioMetadata(value);
  const measured = measureAudioDuration(new Blob(["audio"]), 25.25);
  await vi.advanceTimersByTimeAsync(4000);
  expect(await measured).toBe(25.25);
});
it("prefers valid metadata and rejects empty audio", async () => {
  audioMetadata(24.75);
  expect(await measureAudioDuration(new Blob(["voice"]), 1)).toBe(24.75);
  await expect(measureAudioDuration(new Blob(), 25)).rejects.toThrow(/empty/);
});
it("keeps every gap in one capture and waits for draft persistence before processing", async () => {
  vi.useFakeTimers();
  audioMetadata(NaN);
  const stop = vi.fn();
  class Recorder {
    static isTypeSupported() {
      return true;
    }
    state = "inactive";
    mimeType = "audio/webm";
    ondataavailable?: (event: { data: Blob }) => void;
    onstop?: () => void;
    start() {
      this.state = "recording";
      this.ondataavailable?.({ data: new Blob(["first"]) });
    }
    stop() {
      stop();
      this.state = "inactive";
      this.ondataavailable?.({ data: new Blob(["last"]) });
      this.onstop?.();
    }
  }
  vi.stubGlobal("MediaRecorder", Recorder);
  vi.stubGlobal("navigator", {
    mediaDevices: { getUserMedia: async () => ({ getTracks: () => [] }) },
  });
  const RecordScreen = Route.options.component!;
  render(<RecordScreen />);
  expect(screen.getByText("Auto Detect").className).toContain("bg-sage");
  await act(async () => {
    fireEvent.click(screen.getByLabelText("Tap to record memory"));
  });
  let elapsed = 0;
  for (const seconds of [2, 5, 10, 15]) {
    await act(async () => vi.advanceTimersByTimeAsync(seconds * 1000).then(() => {}));
    elapsed += seconds;
    expect(screen.getByText("Listening... 0:" + String(elapsed).padStart(2, "0"))).toBeTruthy();
    expect(stop).not.toHaveBeenCalled();
  }
  fireEvent.click(screen.getByText("Finish"));
  await act(async () => vi.advanceTimersByTimeAsync(4000).then(() => {}));
  let finish!: () => void;
  saveDraft.mockImplementationOnce(
    () =>
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
  );
  fireEvent.click(screen.getByText("Continue"));
  expect(saveDraft).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      durationSec: 32,
      detectedLanguage: "Auto Detect",
      audioBlob: expect.objectContaining({ size: 9 }),
    }),
  );
  expect(navigate).not.toHaveBeenCalled();
  await act(async () => finish());
  expect(navigate).toHaveBeenCalledWith({ to: "/processing", search: { submit: "1" } });
  expect(stop).toHaveBeenCalledTimes(1);
});
