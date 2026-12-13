import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowRight, Play, Sparkles, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useStorybook } from "@/lib/storybook-store";
import { memoryNodes } from "@/lib/story-discovery";
import { BottomNav, StorybookShell } from "@/components/StorybookChrome";
import { CONSTELLATION_EDGES } from "@/lib/story-data";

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
  const { stories } = useStorybook();
  const nodes = useMemo(() => memoryNodes(stories), [stories]);
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const [selected, setSelected] = useState<string | null>(null);
  const selectedNode = selected ? nodeMap.get(selected) : undefined;
  const extent = nodes.reduce((max, n) => Math.max(max, Math.abs(n.x - 50), Math.abs(n.y - 50)), 0);
  const fit = Math.min(1, 49 / (extent + 16));
  const [view, setView] = useState<{ scale: number; x: number; y: number } | null>(null);
  const camera = view ?? { scale: fit, x: 0, y: 0 };
  const map = useRef<HTMLElement>(null);
  const drag = useRef<{ id: number; x: number; y: number } | null>(null);
  const zoom = useCallback(
    (factor: number, x = 0, y = 0) => {
      setView((previous) => {
        const current = previous ?? { scale: fit, x: 0, y: 0 };
        const scale = Math.min(3, Math.max(Math.min(fit, 0.45), current.scale * factor));
        const ratio = scale / current.scale;
        return { scale, x: x + (current.x - x) * ratio, y: y + (current.y - y) * ratio };
      });
    },
    [fit],
  );
  useEffect(() => {
    const element = map.current!;
    function wheel(event: WheelEvent) {
      event.preventDefault();
      const rect = element.getBoundingClientRect();
      zoom(
        Math.exp(-Math.max(-200, Math.min(200, event.deltaY)) * 0.002),
        event.clientX - rect.left - rect.width / 2,
        event.clientY - rect.top - rect.height / 2,
      );
    }
    element.addEventListener("wheel", wheel, { passive: false });
    return () => element.removeEventListener("wheel", wheel);
  }, [zoom]);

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
        <div className="relative z-10 flex justify-center gap-3 text-parchment">
          <button className="p-2" aria-label="Zoom out" onClick={() => zoom(0.8)}>
            &minus;
          </button>
          <button className="p-2" onClick={() => setView(null)}>
            Reset view
          </button>
          <button className="p-2" aria-label="Zoom in" onClick={() => zoom(1.25)}>
            +
          </button>
        </div>
        <main
          ref={map}
          aria-label="Memory map"
          className="relative z-10 my-2 flex-1 min-h-[430px] w-full touch-none select-none overflow-hidden cursor-grab active:cursor-grabbing"
          onPointerDown={(e) => {
            if (e.button !== 0 || (e.target as Element).closest("button")) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            drag.current = { id: e.pointerId, x: e.clientX - camera.x, y: e.clientY - camera.y };
          }}
          onPointerMove={(e) => {
            const start = drag.current;
            if (start?.id === e.pointerId)
              setView({ ...camera, x: e.clientX - start.x, y: e.clientY - start.y });
          }}
          onLostPointerCapture={() => {
            drag.current = null;
          }}
        >
          <div
            className="absolute inset-0"
            style={{ transform: `translate(${camera.x}px,${camera.y}px) scale(${camera.scale})` }}
          >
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
            {nodes.map((node, index) => {
              const isSelected = selectedNode?.id === node.id;
              return (
                <motion.button
                  key={node.id}
                  type="button"
                  onClick={() => setSelected(node.id)}
                  initial={{ opacity: 0, scale: 0.85 }}
                  animate={{ opacity: 1, scale: isSelected ? 1.12 : 1 }}
                  transition={{ delay: Math.min(index, 6) * 0.08, duration: 0.45 }}
                  style={{ left: `${node.x}%`, top: `${node.y}%` }}
                  aria-label={`${node.label} by ${node.storyteller}, ${node.year}`}
                  className="group absolute flex w-24 flex-col items-center -translate-x-1/2 -translate-y-1/2 focus:outline-none"
                >
                  <span
                    className={`relative block h-16 w-16 overflow-hidden rounded-full border-2 transition-all sm:h-[70px] sm:w-[70px] ${
                      isSelected
                        ? "border-mustard shadow-[0_0_24px_rgba(214,181,110,0.9)]"
                        : "border-parchment/75 shadow-[0_0_16px_rgba(248,238,219,0.45)] group-hover:scale-105"
                    }`}
                  >
                    <img src={node.image} alt={node.label} className="h-full w-full object-cover" />
                  </span>
                  <span className="mt-1 block max-w-full truncate rounded-full bg-twilight-deep/75 px-2 py-0.5 text-[10px] font-medium text-parchment backdrop-blur-xs">
                    {node.label}
                  </span>
                </motion.button>
              );
            })}
          </div>
        </main>

        {/* Selected Node Preview Card */}
        <AnimatePresence>
          {selectedNode && (
            <motion.div
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 12 }}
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
                  onClick={() => setSelected(null)}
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
