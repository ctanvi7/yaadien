import { createFileRoute, Link } from "@tanstack/react-router";
import { Heart, Mic, MoreHorizontal, Play, Search, Trash2, X } from "lucide-react";
import { motion } from "motion/react";
import { useState } from "react";
import { BottomNav, StorybookShell } from "@/components/StorybookChrome";
import { useStorybook } from "@/lib/storybook-store";

type FilterTab = "all" | "favorites" | "shared";

export const Route = createFileRoute("/stories/")({
  head: () => ({
    meta: [
      { title: "My Stories — Yaadein" },
      {
        name: "description",
        content: "Your family watercolor storybook bookshelf.",
      },
      { property: "og:title", content: "My Stories — Yaadein" },
      {
        property: "og:description",
        content: "Your family watercolor storybook bookshelf.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: MyStoriesScreen,
});

function MyStoriesScreen() {
  const { stories, toggleFavorite, removePersonalStory } = useStorybook();
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const [deletingStory, setDeletingStory] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState("");

  const confirmDeleteStory = async (storyId: string, title: string) => {
    if (deletingStory) return;
    if (!window.confirm(`Delete “${title}” permanently? This also deletes its original voice recording and illustrations from this browser. This cannot be undone.`)) return;
    setDeletingStory(storyId);
    setDeleteError("");
    try {
      await removePersonalStory(storyId);
      setOpenMenu(null);
    } catch {
      setDeleteError("Could not delete this story. It is still saved; please try again.");
    } finally {
      setDeletingStory(null);
    }
  };

  const deleteMenu = (story: (typeof stories)[number]) =>
    story.isSample ? null : (
      <div className="relative shrink-0">
        <button
          type="button"
          aria-label={`More options for ${story.title}`}
          aria-expanded={openMenu === story.id}
          aria-haspopup="true"
          onClick={() => setOpenMenu((current) => current === story.id ? null : story.id)}
          className="flex h-10 w-10 items-center justify-center rounded-full text-ink hover:bg-parchment-deep focus-visible:outline-2 focus-visible:outline-sage"
        >
          <MoreHorizontal className="h-5 w-5" />
        </button>
        {openMenu === story.id && (
          <div className="absolute right-0 top-full z-30 min-w-44 rounded-xl border border-border bg-card p-1.5 shadow-lg">
            <button
              type="button"
              disabled={deletingStory !== null}
              onClick={() => void confirmDeleteStory(story.id, story.title)}
              className="flex w-full items-center gap-2 rounded-lg px-3 py-2.5 text-left text-sm text-terracotta hover:bg-parchment-deep disabled:opacity-50"
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" />
              {deletingStory === story.id ? "Deleting…" : "Delete story"}
            </button>
          </div>
        )}
      </div>
    );
  const [filter, setFilter] = useState<FilterTab>("all");
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");

  const filteredStories = stories.filter((story) => {
    if (filter === "favorites" && !story.isFavorite) return false;
    if (filter === "shared" && !story.isShared) return false;
    if (query.trim()) {
      const q = query.trim().toLowerCase();
      return (
        story.title.toLowerCase().includes(q) ||
        story.storyteller.toLowerCase().includes(q) ||
        story.tags.some((t) => t.toLowerCase().includes(q))
      );
    }
    return true;
  });

  const featuredStory = filteredStories[0];
  const secondaryStories = filteredStories.slice(1);

  return (
    <StorybookShell>
      {/* Header */}
      <header className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-5 pt-5 pb-3">
        <div className="min-w-0">
          <h1 className="truncate font-serif text-[32px] leading-none font-semibold text-ink">
            My Stories
          </h1>
        </div>
        <div className="flex shrink-0 items-center gap-2.5">
          <button
            type="button"
            onClick={() => {
              setSearchOpen((v) => !v);
              if (searchOpen) setQuery("");
            }}
            aria-label={searchOpen ? "Close search" : "Search stories"}
            className="flex h-10 w-10 items-center justify-center rounded-full text-ink transition-colors hover:bg-parchment-deep"
          >
            {searchOpen ? <X className="h-5 w-5" /> : <Search className="h-5 w-5" />}
          </button>
          <Link
            to="/explorer"
            aria-label="Open Little Explorer profile"
            className="h-10 w-10 overflow-hidden rounded-full border-2 border-sage/60 shadow-xs"
          >
            <img
              src="/illustrations/explorer-avatar.png"
              alt="Little Explorer"
              className="h-full w-full object-cover"
            />
          </Link>
        </div>
      </header>

      {/* Optional search input */}
      {searchOpen && (
        <div className="px-5 pb-3">
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by title, Ajji, Ajja, monsoon..."
            className="w-full rounded-full border border-border bg-card px-4 py-2 text-sm text-ink placeholder:text-muted-foreground focus:ring-2 focus:ring-sage focus:outline-none"
          />
        </div>
      )}

      {/* Filter pills: All, Favorites, Shared */}
      <div className="flex items-center gap-2 px-5 pb-4">
        {(
          [
            { id: "all", label: "All" },
            { id: "favorites", label: "Favorites" },
            { id: "shared", label: "Shared" },
          ] as const
        ).map((tab) => {
          const active = filter === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`min-h-[36px] rounded-full px-4 text-xs font-medium transition-colors ${
                active
                  ? "bg-sage text-primary-foreground shadow-xs"
                  : "bg-parchment-deep/90 text-muted-foreground hover:text-ink"
              }`}
            >
              {tab.label}
            </button>
          );
        })}

        <Link
          to="/record"
          className="ml-auto inline-flex min-h-[36px] items-center gap-1.5 rounded-full border border-sage/50 bg-parchment px-3 text-xs font-medium text-forest hover:bg-parchment-deep"
        >
          <Mic className="h-3.5 w-3.5" />
          <span>Record</span>
        </Link>
      </div>

      {deleteError && <p role="alert" className="mx-5 mb-2 rounded-lg bg-parchment-deep px-3 py-2 text-sm text-terracotta">{deleteError}</p>}

      {/* Bookshelf Content */}
      <main className="flex-1 space-y-4 px-5 pb-6">
        {filteredStories.length === 0 ? (
          <div className="storybook-card rounded-2xl p-6 text-center">
            <p className="font-serif text-xl text-ink">No stories here yet</p>
            <p className="mt-1 text-xs text-muted-foreground">
              Try another filter or record a new family memory.
            </p>
          </div>
        ) : (
          <>
            {/* Featured book-cover card */}
            {featuredStory && (
              <motion.article
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                className="storybook-card overflow-hidden rounded-2xl"
              >
                <Link
                  to="/stories/$storyId"
                  params={{ storyId: featuredStory.id }}
                  className="group relative block aspect-[16/11] w-full overflow-hidden focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sage"
                >
                  <img
                    src={featuredStory.coverImage || "/illustrations/storybook-cottage.png"}
                    alt={featuredStory.title}
                    className="h-full w-full object-cover transition-transform duration-500 motion-safe:group-hover:scale-[1.03] motion-safe:group-active:scale-[0.99] motion-reduce:transition-none"
                  />
                  <div className="absolute inset-0 flex items-center justify-center bg-ink/10">
                    <span className="flex h-12 w-12 items-center justify-center rounded-full bg-ink/55 text-parchment backdrop-blur-xs transition-transform group-hover:scale-105">
                      <Play className="ml-0.5 h-5 w-5 fill-current" />
                    </span>
                  </div>
                </Link>
                <div className="flex items-center justify-between gap-3 px-4 py-3.5">
                  <Link
                    to="/stories/$storyId"
                    params={{ storyId: featuredStory.id }}
                    className="min-w-0 flex-1"
                  >
                    <h2 className="truncate font-serif text-2xl leading-tight font-semibold text-ink">
                      {featuredStory.title}
                    </h2>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      By {featuredStory.storyteller} · {featuredStory.language}
                      {featuredStory.isSample ? " · Sample story" : ""}
                    </p>
                  </Link>
                  <button
                    type="button"
                    onClick={() => toggleFavorite(featuredStory.id)}
                    aria-label={
                      featuredStory.isFavorite ? "Remove from favorites" : "Add to favorites"
                    }
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition-transform active:scale-90"
                  >
                    <Heart
                      className={`h-5 w-5 transition-colors ${
                        featuredStory.isFavorite
                          ? "fill-terracotta text-terracotta"
                          : "text-muted-foreground"
                      }`}
                    />
                  </button>
                  {deleteMenu(featuredStory)}
                </div>
              </motion.article>
            )}

            {/* Secondary horizontal story cards */}
            <div className="space-y-3">
              {secondaryStories.map((story) => (
                <article
                  key={story.id}
                  className="storybook-card flex items-center gap-3.5 overflow-hidden rounded-2xl p-2.5 transition-shadow duration-300 motion-safe:hover:shadow-lg motion-reduce:transition-none"
                >
                  <Link
                    to="/stories/$storyId"
                    params={{ storyId: story.id }}
                    className="group h-20 w-24 shrink-0 overflow-hidden rounded-xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sage"
                  >
                    <img
                      src={story.coverImage || "/illustrations/storybook-cottage.png"}
                      alt={story.title}
                      className="h-full w-full object-cover transition-transform duration-500 motion-safe:group-hover:scale-[1.04] motion-safe:group-active:scale-[0.99] motion-reduce:transition-none"
                    />
                  </Link>
                  <Link
                    to="/stories/$storyId"
                    params={{ storyId: story.id }}
                    className="min-w-0 flex-1"
                  >
                    <h2 className="line-clamp-2 font-serif text-xl leading-snug font-semibold text-ink">
                      {story.title}
                    </h2>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      By {story.storyteller}
                      {story.isSample ? " · Sample story" : ""}
                    </p>
                  </Link>
                  <button
                    type="button"
                    onClick={() => toggleFavorite(story.id)}
                    aria-label={story.isFavorite ? "Remove from favorites" : "Add to favorites"}
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full"
                  >
                    <Heart
                      className={`h-5 w-5 transition-colors ${
                        story.isFavorite
                          ? "fill-terracotta text-terracotta"
                          : "text-muted-foreground"
                      }`}
                    />
                  </button>
                  {deleteMenu(story)}
                </article>
              ))}
            </div>
          </>
        )}
      </main>

      <BottomNav active="home" />
    </StorybookShell>
  );
}
