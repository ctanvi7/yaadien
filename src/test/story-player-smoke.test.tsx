import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { Route } from "@/routes/stories.$storyId_.play";

const { story } = vi.hoisted(() => ({
  story: {
    id: "memory-smoke",
    title: "A saved memory",
    isSample: false,
    language: "Hindi",
    durationSec: 20,
    audioUrl: "blob:original-voice",
    scenes: [
      {
        id: "first",
        caption: "Grandma told a story.",
        originalCaption: "दादी ने कहानी सुनाई।",
        startSec: 0,
        endSec: 10,
        image: "/first.png",
      },
      {
        id: "second",
        caption: "We listened together.",
        originalCaption: "हमने साथ सुना।",
        startSec: 10,
        endSec: 20,
        image: "/second.png",
      },
    ],
  },
}));

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: unknown) => ({
    options,
    useParams: () => ({ storyId: story.id }),
  }),
  Link: ({ children }: { children: React.ReactNode }) => <a href="/stories">{children}</a>,
}));
vi.mock("@/lib/storybook-store", () => ({
  useStorybook: () => ({
    getStoryById: () => story,
    storiesReady: true,
    settings: { autoPlayStories: true, gentleAnimations: false, screenOffAudio: false },
  }),
}));

it("opens a legacy two-page saved book silently and follows the audio after pausing, seeking and changing caption mode", () => {
  const Player = Route.options.component!;
  const { container, unmount } = render(<Player />);
  const audio = container.querySelector("audio")!;
  expect(audio.src).toBe("blob:original-voice");
  expect(audio.autoplay).toBe(false);
  expect(screen.queryByRole("button", { name: "Toggle ambient monsoon rain sound" })).toBeNull();
  expect(screen.queryByRole("region", { name: "Illustration diagnostics" })).toBeNull();
  expect(screen.getByRole("button", { name: "Play story narration" })).toBeTruthy();

  const shown = () => container.querySelector("mark")?.textContent;
  expect(shown()).toBe("दादी");
  audio.currentTime = 6;
  fireEvent.timeUpdate(audio);
  expect(shown()).toBe("कहानी");
  fireEvent.pause(audio);
  expect(shown()).toBe("कहानी");
  audio.currentTime = 1;
  fireEvent.seeked(audio);
  expect(shown()).toBe("दादी");
  expect(container.querySelector("mark")?.parentElement?.textContent).not.toContain("कहानी");

  fireEvent.change(screen.getByLabelText("Caption mode"), { target: { value: "full" } });
  expect(shown()).toBeUndefined();
  expect(screen.getByText("दादी ने कहानी सुनाई।")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Toggle larger caption text" }));
  expect(
    screen.getByRole("button", { name: "Toggle larger caption text" }).getAttribute("aria-pressed"),
  ).toBe("true");
  fireEvent.click(screen.getByRole("button", { name: "Show English captions" }));
  expect(screen.getByText("Grandma told a story.")).toBeTruthy();
  expect(audio.src).toBe("blob:original-voice");
  fireEvent.click(screen.getByRole("button", { name: "Show Hindi captions" }));
  fireEvent.change(screen.getByLabelText("Caption mode"), { target: { value: "follow" } });
  audio.currentTime = 12;
  fireEvent.seeked(audio);
  expect(shown()).toBe("हमने");
  unmount();
});

it.each([2, 3, 4, 5, 8, 12])("navigates and replays %i pages with missing artwork", (count) => {
  const original = story.scenes;
  story.scenes = Array.from({ length: count }, (_, index) => ({
    ...original[0]!,
    id: String(index),
    image: "",
    startSec: (index * 20) / count,
    endSec: ((index + 1) * 20) / count,
  }));
  const Player = Route.options.component!;
  const { container, unmount } = render(<Player />);
  try {
    const next = screen.getByLabelText("Next page") as HTMLButtonElement;
    const previous = screen.getByLabelText("Previous page") as HTMLButtonElement;
    const audio = container.querySelector("audio")!;
    expect(previous.disabled).toBe(true);
    for (let page = 1; page <= count; page++) {
      expect(screen.getByText(`Page ${page} of ${count}`)).toBeTruthy();
      fireEvent.click(next);
      audio.currentTime = Math.floor(audio.currentTime * 1e6) / 1e6;
      fireEvent.seeked(audio);
    }
    expect(next.disabled).toBe(true);
    fireEvent.click(previous);
    expect(screen.getByText(`Page ${count - 1} of ${count}`)).toBeTruthy();
    audio.currentTime = 20;
    fireEvent.timeUpdate(audio);
    vi.spyOn(audio, "play").mockResolvedValue();
    fireEvent.click(screen.getByLabelText("Replay story narration"));
    expect(audio.currentTime).toBe(0);
  } finally {
    unmount();
    story.scenes = original;
  }
});
