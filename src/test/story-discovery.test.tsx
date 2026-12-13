import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import {
  FAMILY_COLLECTIONS,
  INITIAL_STORIES,
  CONSTELLATION_NODES,
  type StoryItem,
} from "@/lib/story-data";
import { belongsToCollection, memoryNodes } from "@/lib/story-discovery";
import { Route as MapRoute } from "@/routes/constellation";
import { Route as ShelfRoute } from "@/routes/stories.index";
import { Route as ExplorerRoute } from "@/routes/explorer";

const personal: StoryItem = {
  ...INITIAL_STORIES[0]!,
  id: "memory-legacy",
  title: "Our sweet memory",
  isSample: false,
  summary: "",
  tags: [],
  approvedTranscript: "Every Deepavali my grandmother prepared sweets.",
};
const stories = [personal, ...INITIAL_STORIES];
vi.mock("@/lib/storybook-store", () => ({ useStorybook: () => ({ stories }) }));
vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: unknown) => ({ options }),
  Link: ({
    to,
    params,
    children,
  }: {
    to: string;
    params?: { storyId: string };
    children: React.ReactNode;
  }) => <a href={to.replace("$storyId", params?.storyId ?? "")}>{children}</a>,
}));

it("uses multiple known collections for old stories and keeps curated sample memberships", () => {
  const ids = (s: StoryItem) =>
    FAMILY_COLLECTIONS.filter((c) => belongsToCollection(s, c)).map((c) => c.id);
  expect(ids(personal)).toEqual(
    expect.arrayContaining(["grandmas-childhood", "our-festivals", "family-recipes"]),
  );
  expect(
    ids({ ...personal, approvedTranscript: "My mother taught me how to make rasam." }),
  ).toEqual(expect.arrayContaining(["family-recipes", "family-traditions"]));
  expect(ids(INITIAL_STORIES[0]!)).toEqual(["grandmas-childhood", "family-recipes"]);
});

it("shows personal books on the shelf and opens them from Explorer and the map", () => {
  const Shelf = ShelfRoute.options.component!,
    Explorer = ExplorerRoute.options.component!,
    MapScreen = MapRoute.options.component!;
  const { rerender, unmount } = render(<Shelf />);
  expect(screen.getByText(personal.title)).toBeTruthy();
  rerender(<Explorer />);
  fireEvent.click(screen.getByText("Our Festivals"));
  expect(screen.getByText(personal.title).closest("a")?.getAttribute("href")).toBe(
    "/stories/memory-legacy/play",
  );
  rerender(<MapScreen />);
  fireEvent.click(screen.getByLabelText(/Our sweet memory by/));
  expect(screen.getByText("Listen").closest("a")?.getAttribute("href")).toBe(
    "/stories/memory-legacy/play",
  );
  unmount();
});

it("lays out stable distinct nodes and drops deleted stories", () => {
  const books = Array.from({ length: 80 }, (_, i) => ({ ...personal, id: "memory-" + i }));
  const nodes = memoryNodes(books);
  expect(memoryNodes([...books].reverse())).toEqual(nodes);
  expect(new Set(nodes.map((n) => [n.x, n.y].join(","))).size).toBe(nodes.length);
  expect(memoryNodes(INITIAL_STORIES)).toEqual(CONSTELLATION_NODES);
  expect(memoryNodes(books.slice(1)).some((n) => n.storyId === "memory-0")).toBe(false);
});
