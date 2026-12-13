import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowRight, Play, Sparkles, X } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useState } from "react";
import { BottomNav, StorybookShell } from "@/components/StorybookChrome";
import {
  CONSTELLATION_EDGES,
  CONSTELLATION_NODES,
  type ConstellationNode,
} from "@/lib/story-data";

export const Route = createFileRoute("/constellation")({
  head: () => ({
    meta: [
      { title: "Our Memory Constellation — Yaadein" },
      {
        name: "description",
        content: "Explore interconnected family memories across generations.",
      },
      { property: "og:title", content: "Our Memory Constellation — Yaadein" },
      {
        property: "og:description",
        content: "Explore interconnected family memories across generations.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: ConstellationScreen,
});

function ConstellationScreen() {
  const [selectedNode, setSelectedNode] = useState<ConstellationNode | null>(null);
  const reduceMotion = useReducedMotion();

  const nodeMap = new Map(CONSTELLATION_NODES.map((n) => [n.id, n]));

  return (
    <StorybookShell dark className="overflow-hidden">
      <div className="relative flex flex-1 flex-col">
        {/* Deep twilight sky watercolor backdrop */}
        <img
          src="/illustrations/constellation-sky.png"
          alt=""
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-90"
        />
        <div
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              "linear-gradient(180deg, oklch(0.24 0.055 262 / 0.55) 0%, oklch(0.28 0.05 256 / 0.2) 55%, oklch(0.22 0.05 262 / 0.65) 100%)",
          }}
        />

        {/* Header */}
        <header className="relative z-10 px-6 pt-8 text-center">
          <h1 className="font-serif text-[32px] leading-tight font-semibold text-parchment">
            Our Memory
            <br />
            Constellation
          </h1>
          <p className="mt-2 font-serif text-base text-parchment/85">
            A constellation of memories, for generations.
            <Sparkles className="ml-1 inline h-4 w-4 text-mustard" />
          </p>
        </header>

        {/* Interactive Star Map */}
        <main className="relative z-10 my-2 flex-1 min-h-[430px] w-full">
          {/* Watercolor starlight: three brief twinkles on entrance, never an endless loop. */}
          {!reduceMotion && (
            <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
              {[
                { left: "16%", top: "14%", delay: 0.2 },
                { left: "83%", top: "30%", delay: 0.7 },
                { left: "67%", top: "80%", delay: 1.1 },
              ].map((star) => (
                <motion.span
                  key={star.left}
                  className="absolute h-1.5 w-1.5 rounded-full bg-[#f7e4af]"
                  style={{
                    left: star.left,
                    top: star.top,
                    boxShadow: "0 0 13px 4px rgba(247,228,175,0.48)",
                  }}
                  initial={{ opacity: 0, scale: 0.4 }}
                  animate={{ opacity: [0, 0.85, 0], scale: [0.4, 1.3, 0.6] }}
                  transition={{ delay: star.delay, duration: 1.7, ease: "easeInOut" }}
                />
              ))}
            </div>
          )}

          {/* Constellation connecting lines */}
          <svg
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 h-full w-full"
          >
            {CONSTELLATION_EDGES.map(([fromId, toId]) => {
              const a = nodeMap.get(fromId);
              const b = nodeMap.get(toId);
              if (!a || !b) return null;
              return (
                <line
                  key={`${fromId}-${toId}`}
                  x1={a.x}
                  y1={a.y}
                  x2={b.x}
                  y2={b.y}
                  stroke="var(--mustard)"
                  strokeOpacity="0.45"
                  strokeWidth="0.4"
                  strokeDasharray="1.2 1.2"
                />
              );
            })}
          </svg>

          {/* Glowing memory nodes */}
          {CONSTELLATION_NODES.map((node, index) => {
            const isSelected = selectedNode?.id === node.id;
            return (
              <motion.button
                key={node.id}
                type="button"
                onClick={() => setSelectedNode(node)}
                initial={reduceMotion ? false : { opacity: 0, scale: 0.85 }}
                animate={{ opacity: 1, scale: isSelected ? 1.08 : 1 }}
                transition={{ delay: reduceMotion ? 0 : index * 0.08, duration: reduceMotion ? 0 : 0.38 }}
                style={{ left: `${node.x}%`, top: `${node.y}%` }}
                aria-label={`${node.label} by ${node.storyteller}, ${node.year}`}
                className="group absolute -translate-x-1/2 -translate-y-1/2 rounded-full focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-mustard"
              >
                <span
                  className={`relative block h-16 w-16 overflow-hidden rounded-full border-2 transition-all sm:h-[70px] sm:w-[70px] ${
                    isSelected
                      ? "border-mustard shadow-[0_0_24px_rgba(214,181,110,0.9)]"
                      : "border-parchment/75 shadow-[0_0_16px_rgba(248,238,219,0.45)] group-hover:scale-105"
                  }`}
                >
                  <img
                    src={node.image}
                    alt={node.label}
                    className="h-full w-full object-cover"
                  />
                </span>
                <span className="mt-1 block rounded-full bg-twilight-deep/75 px-2 py-0.5 text-[10px] font-medium text-parchment backdrop-blur-xs">
                  {node.label}
                </span>
              </motion.button>
            );
          })}
        </main>

        {/* Selected Node Preview Card */}
        <AnimatePresence>
          {selectedNode && (
            <motion.div
              initial={reduceMotion ? false : { opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              exit={reduceMotion ? { opacity: 1 } : { opacity: 0, y: 12 }}
              transition={{ duration: reduceMotion ? 0 : 0.28 }}
              className="relative z-20 mx-4 mb-3 rounded-2xl border border-mustard/50 bg-parchment p-4 text-ink shadow-xl"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-[11px] font-semibold tracking-wider uppercase text-forest">
                    {selectedNode.storyteller} · {selectedNode.year}
                  </p>
                  <h2 className="font-serif text-xl font-semibold text-ink">
                    {selectedNode.label}
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedNode(null)}
                  aria-label="Close memory preview"
                  className="rounded-full p-1 text-muted-foreground hover:bg-parchment-deep"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                {selectedNode.snippet}
              </p>
              <div className="mt-3 flex items-center gap-2">
                <Link
                  to="/stories/$storyId/play"
                  params={{ storyId: selectedNode.storyId }}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full bg-sage px-4 text-xs font-medium text-primary-foreground"
                >
                  <Play className="h-3.5 w-3.5 fill-current" />
                  <span>Listen</span>
                </Link>
                <Link
                  to="/stories/$storyId"
                  params={{ storyId: selectedNode.storyId }}
                  className="inline-flex min-h-[38px] items-center rounded-full border border-border px-4 text-xs font-medium text-forest"
                >
                  Story Details
                </Link>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Bottom CTA */}
        <div className="relative z-10 px-6 pb-5 text-center">
          <Link
            to="/stories"
            className="storybook-pill inline-flex min-h-[48px] w-full max-w-[260px] items-center justify-center gap-2 rounded-full px-6 text-sm font-medium text-ink transition-transform active:scale-95"
          >
            <span>Explore Family Stories</span>
            <ArrowRight className="h-4 w-4 text-forest" />
          </Link>
        </div>
      </div>

      <BottomNav active="map" dark />
    </StorybookShell>
  );
}