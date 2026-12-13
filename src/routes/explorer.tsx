import { createFileRoute, Link } from "@tanstack/react-router";
import { Play, Sprout } from "lucide-react";
import { useState } from "react";
import { BottomNav, StorybookShell } from "@/components/StorybookChrome";
import { FAMILY_COLLECTIONS, type FamilyCollection } from "@/lib/story-data";
import { belongsToCollection } from "@/lib/story-discovery";
import { useStorybook } from "@/lib/storybook-store";

export const Route = createFileRoute("/explorer")({
  head: () => ({
    meta: [
      { title: "Hello, Little Explorer! — Yaadein" },
      {
        name: "description",
        content: "Curated family story collections for grandchildren to explore.",
      },
      { property: "og:title", content: "Hello, Little Explorer! — Yaadein" },
      {
        property: "og:description",
        content: "Curated family story collections for grandchildren to explore.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: LittleExplorerScreen,
});

function LittleExplorerScreen() {
  const { stories } = useStorybook();
  const [selectedCollection, setSelectedCollection] = useState<FamilyCollection | null>(null);

  const collectionStories = selectedCollection
    ? stories.filter((s) => belongsToCollection(s, selectedCollection))
    : [];

  return (
    <StorybookShell className="overflow-hidden">
      {/* Header */}
      <header className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-5 pt-6 pb-4">
        <div className="min-w-0">
          <h1 className="font-serif text-[28px] leading-tight font-semibold text-ink">
            Hello, Little Explorer!
            <Sprout className="ml-1.5 inline h-5 w-5 text-sage" />
          </h1>
          <p className="mt-0.5 text-sm text-muted-foreground">Family collections on this device</p>
        </div>
        <div className="h-14 w-14 shrink-0 overflow-hidden rounded-full border-2 border-mustard/70 shadow-sm">
          <img
            src="/illustrations/explorer-avatar.png"
            alt="Little Explorer avatar"
            className="h-full w-full object-cover"
          />
        </div>
      </header>

      <main className="flex flex-1 flex-col px-5 pb-4">
        <div className="flex items-center justify-between">
          <h2 className="font-serif text-xl font-semibold text-ink">Your Collections</h2>
          {selectedCollection && (
            <button
              type="button"
              onClick={() => setSelectedCollection(null)}
              className="text-xs font-medium text-forest underline-offset-4 hover:underline"
            >
              Show all
            </button>
          )}
        </div>

        {/* Curated Collection Grid */}
        <div className="mt-3 grid grid-cols-2 gap-3">
          {FAMILY_COLLECTIONS.map((col) => {
            const isSelected = selectedCollection?.id === col.id;
            return (
              <button
                key={col.id}
                type="button"
                onClick={() => setSelectedCollection(isSelected ? null : col)}
                className={`storybook-card group overflow-hidden rounded-2xl text-left transition-all ${
                  isSelected ? "ring-2 ring-forest" : ""
                }`}
              >
                <div className="aspect-[16/10] w-full overflow-hidden">
                  <img
                    src={col.image}
                    alt={col.title}
                    className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                  />
                </div>
                <div className="p-3">
                  <p className="font-serif text-[17px] leading-snug font-semibold text-ink">
                    {col.title}
                  </p>
                  <p className="mt-0.5 line-clamp-1 text-[11px] text-muted-foreground">
                    {col.subtitle}
                  </p>
                </div>
              </button>
            );
          })}
        </div>

        {/* Inline collection stories drawer */}
        {selectedCollection && (
          <section className="storybook-card mt-4 rounded-2xl p-3.5">
            <p className="text-xs font-semibold tracking-wider uppercase text-forest">
              In {selectedCollection.title}
            </p>
            <div className="mt-2.5 space-y-2">
              {collectionStories.map((story) => (
                <Link
                  key={story.id}
                  to="/stories/$storyId/play"
                  params={{ storyId: story.id }}
                  className="flex items-center justify-between gap-3 rounded-xl bg-parchment/90 p-2 hover:bg-parchment-deep"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <img
                      src={story.coverImage}
                      alt={story.title}
                      className="h-11 w-14 shrink-0 rounded-lg object-cover"
                    />
                    <div className="min-w-0">
                      <p className="truncate font-serif text-base font-semibold text-ink">
                        {story.title}
                      </p>
                      <p className="text-[11px] text-muted-foreground">By {story.storyteller}</p>
                    </div>
                  </div>
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-sage text-primary-foreground">
                    <Play className="ml-0.5 h-3.5 w-3.5 fill-current" />
                  </span>
                </Link>
              ))}
            </div>
          </section>
        )}

        {/* Nostalgic Village Landscape Footer Artwork */}
        <div className="mt-auto pt-5">
          <div className="overflow-hidden rounded-2xl border border-border/60">
            <img
              src="/illustrations/welcome-hero.png"
              alt="Indian village landscape with tiled houses and trees"
              className="h-32 w-full object-cover object-bottom"
            />
          </div>
        </div>
      </main>

      <BottomNav active="family" />
    </StorybookShell>
  );
}
