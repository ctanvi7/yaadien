import { createFileRoute, Link } from "@tanstack/react-router";
import { ChevronLeft, Heart, Play, Share2, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { StorybookShell } from "@/components/StorybookChrome";
import { formatTimecode } from "@/lib/story-data";
import { useStorybook } from "@/lib/storybook-store";

export const Route = createFileRoute("/stories/$storyId")({
  head: () => ({
    meta: [
      { title: "Story Details — Yaadein" },
      {
        name: "description",
        content: "Read and listen to a cherished Indian family watercolor memory.",
      },
      { property: "og:title", content: "Story Details — Yaadein" },
      {
        property: "og:description",
        content: "Read and listen to a cherished Indian family watercolor memory.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: StoryDetailScreen,
});

function StoryDetailScreen() {
  const { storyId } = Route.useParams();
  const { stories, storiesReady, getStoryById, toggleFavorite } = useStorybook();
  const story = getStoryById(storyId);
  if (!story) {
    return (
      <StorybookShell className="items-center justify-center gap-4 p-6 text-center">
        <p role="status">
          {storiesReady ? "This story is unavailable on this device." : "Opening your story…"}
        </p>
        <Link to="/stories" className="text-forest underline">
          Back to My Stories
        </Link>
      </StorybookShell>
    );
  }

  const related = stories.filter((s) => s.id !== story.id);

  const handleShare = () => {
    toast.success(`Shared "${story.title}" with your family circle.`);
  };

  return (
    <StorybookShell className="overflow-hidden">
      {/* Watercolor Artwork Header */}
      <div className="relative h-64 w-full overflow-hidden">
        <img
          src={story.coverImage || "/illustrations/storybook-cottage.png"}
          alt={story.title}
          className="h-full w-full object-cover"
        />
        <div className="absolute inset-x-0 top-0 flex items-center justify-between px-4 pt-4">
          <Link
            to="/stories"
            aria-label="Back to My Stories"
            className="flex h-10 w-10 items-center justify-center rounded-full bg-parchment/85 text-forest shadow-sm backdrop-blur-xs"
          >
            <ChevronLeft className="h-5 w-5" />
          </Link>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => toggleFavorite(story.id)}
              aria-label={story.isFavorite ? "Remove from favorites" : "Add to favorites"}
              className="flex h-10 w-10 items-center justify-center rounded-full bg-parchment/85 shadow-sm backdrop-blur-xs"
            >
              <Heart
                className={`h-5 w-5 ${
                  story.isFavorite ? "fill-terracotta text-terracotta" : "text-forest"
                }`}
              />
            </button>
            <button
              type="button"
              onClick={handleShare}
              aria-label="Share story with family"
              className="flex h-10 w-10 items-center justify-center rounded-full bg-parchment/85 text-forest shadow-sm backdrop-blur-xs"
            >
              <Share2 className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Story Info */}
      <main className="flex flex-1 flex-col px-5 pt-5 pb-8">
        <h1 className="font-serif text-[32px] leading-tight font-semibold text-ink">
          {story.title}
        </h1>
        <p className="mt-1 font-serif text-lg text-muted-foreground">
          A memory by {story.storyteller} · {story.era}
        </p>

        {/* Category pills */}
        <div className="mt-3.5 flex flex-wrap gap-2">
          {story.tags.map((tag) => (
            <span
              key={tag}
              className="rounded-full border border-border/80 bg-parchment-deep/80 px-3.5 py-1 text-xs font-medium text-ink"
            >
              {tag}
            </span>
          ))}
          <span className="rounded-full border border-border/80 bg-parchment-deep/80 px-3.5 py-1 text-xs text-muted-foreground">
            {formatTimecode(story.durationSec)}
          </span>
        </div>

        {/* Summary */}
        <p className="mt-4 font-serif text-lg leading-relaxed text-ink/90">{story.summary}</p>

        {/* Primary Play Story button */}
        <div className="mt-5 flex flex-col gap-2.5">
          <Link
            to="/stories/$storyId/play"
            params={{ storyId: story.id }}
            className="inline-flex min-h-[52px] w-full items-center justify-center gap-2.5 rounded-full bg-sage px-6 text-base font-medium text-primary-foreground shadow-sm transition-colors hover:bg-forest"
          >
            <Play className="h-5 w-5 fill-current" />
            <span>Play Story</span>
          </Link>

          <Link
            to="/stories/$storyId/then-and-now"
            params={{ storyId: story.id }}
            className="storybook-pill inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-full px-5 text-sm font-medium text-forest transition-colors hover:bg-parchment-deep"
          >
            <Sparkles className="h-4 w-4 text-mustard" />
            <span>Then & Now Activity</span>
          </Link>
        </div>

        {/* Related Memories */}
        <section className="mt-7">
          <h2 className="font-serif text-xl font-semibold text-ink">Related Memories</h2>
          <div className="mt-3 grid grid-cols-2 gap-3">
            {related.map((item) => (
              <Link
                key={item.id}
                to="/stories/$storyId"
                params={{ storyId: item.id }}
                className="storybook-card group overflow-hidden rounded-2xl"
              >
                <div className="aspect-[4/3] w-full overflow-hidden">
                  <img
                    src={item.coverImage || "/illustrations/storybook-cottage.png"}
                    alt={item.title}
                    className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                  />
                </div>
                <div className="p-2.5">
                  <p className="truncate font-serif text-base font-semibold text-ink">
                    {item.title}
                  </p>
                  <p className="text-[11px] text-muted-foreground">By {item.storyteller}</p>
                </div>
              </Link>
            ))}
          </div>
        </section>
      </main>
    </StorybookShell>
  );
}
