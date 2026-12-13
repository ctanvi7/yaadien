import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { StorybookPreparation } from "@/components/StorybookPreparation";
import type { PersistedPersonalStory } from "@/lib/media-db";

const { navigate, load, active, open } = vi.hoisted(() => ({
  navigate: vi.fn(async () => {}),
  open: vi.fn(),
  load: vi.fn(),
  active: vi.fn(),
}));

vi.mock("@tanstack/react-router", () => ({
  useNavigate: () => navigate,
  Link: ({ children }: { children: React.ReactNode }) => (
    <a
      href="/stories/test/play"
      onClick={(event) => {
        event.preventDefault();
        open();
      }}
    >
      {children}
    </a>
  ),
}));
vi.mock("@/lib/storybook-store", () => ({ useStorybook: () => ({ storiesReady: true }) }));
vi.mock("@/components/StorybookChrome", () => ({
  StorybookShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock("@/lib/media-db", () => ({ loadPersonalStoryById: load }));
vi.mock("@/lib/storybook-pipeline", async (importActual) => ({
  ...(await importActual<typeof import("@/lib/storybook-pipeline")>()),
  isPreparingStory: active,
}));

function story(ready: number, lastBlob = true, total = 4): PersistedPersonalStory {
  return {
    id: "memory-test",
    planning: "finished",
    scenes: Array.from({ length: total }, (_, index) => ({
      imageStatus: index < ready ? "ready" : "generating",
      ...(index < ready && (index < total - 1 || lastBlob)
        ? { imageBlob: new Blob(["image"]) }
        : {}),
    })),
  } as PersistedPersonalStory;
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.clearAllMocks();
});

it.each([2, 4, 8, 12])("auto-opens only after all %i actual images are saved", async (total) => {
  vi.useFakeTimers();
  active.mockReturnValue(true);
  load.mockResolvedValue(story(total, false, total));
  render(<StorybookPreparation storyId="memory-test" />);
  await act(async () => {});
  expect(navigate).not.toHaveBeenCalled();
  load.mockResolvedValue(story(total, true, total));
  await act(async () => {
    await vi.advanceTimersByTimeAsync(750);
  });
  expect(navigate).toHaveBeenCalledWith({
    to: "/stories/$storyId/play",
    params: { storyId: "memory-test" },
    replace: true,
  });
});

it("offers early opening after 20 seconds while two pages are still painting", async () => {
  vi.useFakeTimers();
  active.mockReturnValue(true);
  load.mockResolvedValue(story(2));
  render(<StorybookPreparation storyId="memory-test" />);
  await act(async () => {});
  expect(screen.queryByText("Open storybook now")).toBeNull();
  await act(async () => {
    await vi.advanceTimersByTimeAsync(20_000);
  });
  expect(screen.getByText("Open storybook now")).toBeTruthy();
  fireEvent.click(screen.getByText("Keep waiting"));
  expect(screen.queryByText("Keep waiting")).toBeNull();
  expect(screen.getByText("Open storybook now")).toBeTruthy();
  expect(navigate).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("link", { name: "Open storybook now" }));
  expect(open).toHaveBeenCalledOnce();
  expect(active()).toBe(true);
  expect(screen.getByText("2 of 4 watercolor pages saved.")).toBeTruthy();
});

it("immediately offers the saved story when generation stopped or a refresh interrupted it", async () => {
  active.mockReturnValue(false);
  load.mockResolvedValue(story(2));
  render(<StorybookPreparation storyId="memory-test" />);
  await act(async () => {});
  expect(screen.getByText("Open storybook now")).toBeTruthy();
  expect(screen.getByText(/original voice are safely saved/)).toBeTruthy();
  expect(navigate).not.toHaveBeenCalled();
});

it("shows the planning status without waiting cards until painting begins", async () => {
  vi.useFakeTimers();
  active.mockReturnValue(true);
  load.mockResolvedValue({ ...story(0), planning: "started" });
  render(<StorybookPreparation storyId="memory-test" />);
  await act(async () => {});
  expect(screen.getByText("Understanding your memory")).toBeTruthy();
  expect(screen.queryByRole("list", { name: "Watercolor page progress" })).toBeNull();
  load.mockResolvedValue(story(2));
  await act(async () => {
    await vi.advanceTimersByTimeAsync(750);
  });
  expect(screen.getByText("Painting your storybook…")).toBeTruthy();
  expect(screen.getByText("Painting page 3.")).toBeTruthy();
});
