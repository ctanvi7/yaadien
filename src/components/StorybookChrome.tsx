import { Link } from "@tanstack/react-router";
import { Home, Settings, Sparkles, Users } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * Centered mobile-first storybook shell.
 * Full-bleed on phones; gently framed on desktop with warm parchment surround.
 */
export function StorybookShell({
  children,
  className,
  dark = false,
}: {
  children: ReactNode;
  className?: string;
  dark?: boolean;
}) {
  return (
    <div className="min-h-dvh w-full bg-parchment-deep/70 sm:flex sm:items-start sm:justify-center sm:py-6">
      <div
        className={cn(
          "relative mx-auto flex min-h-dvh w-full max-w-[430px] flex-col overflow-x-clip sm:min-h-[844px] sm:rounded-[34px] sm:border sm:border-border/80 sm:shadow-2xl",
          dark ? "bg-twilight-deep text-primary-foreground" : "paper-surface text-foreground",
          className,
        )}
      >
        {children}
      </div>
    </div>
  );
}

/** Delicate hand-drawn botanical leaf sprig matching the YAADEIN wordmark */
export function BotanicalLeafSprig({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 64 46"
      fill="none"
      aria-hidden="true"
      className={cn("h-9 w-12 text-forest", className)}
    >
      <path
        d="M32 42C32 30 32 18 32 8"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
      <path
        d="M32 14C28 8 31 3 32 2C33 3 36 8 32 14Z"
        fill="var(--sage)"
        fillOpacity="0.82"
        stroke="currentColor"
        strokeWidth="1.2"
      />
      <path
        d="M32 28C22 25 14 19 11 12C19 12 27 17 32 24"
        fill="var(--sage)"
        fillOpacity="0.72"
        stroke="currentColor"
        strokeWidth="1.2"
        strokeLinejoin="round"
      />
      <path
        d="M32 28C42 25 50 19 53 12C45 12 37 17 32 24"
        fill="var(--sage)"
        fillOpacity="0.65"
        stroke="currentColor"
        strokeWidth="1.2"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Hand-drawn floral corner accents for parchment screens */
export function BotanicalCornerFlourish({
  position,
  className,
}: {
  position: "top-left" | "top-right" | "bottom-left" | "bottom-right";
  className?: string;
}) {
  const posClass =
    position === "top-left"
      ? "top-0 left-0"
      : position === "top-right"
        ? "top-0 right-0 -scale-x-100"
        : position === "bottom-left"
          ? "bottom-0 left-0 -scale-y-100"
          : "bottom-0 right-0 -scale-x-100 -scale-y-100";

  return (
    <svg
      viewBox="0 0 140 120"
      fill="none"
      aria-hidden="true"
      className={cn("pointer-events-none absolute h-28 w-32 opacity-75", posClass, className)}
    >
      <path
        d="M6 106C16 74 34 46 66 24C84 12 104 8 122 6"
        stroke="var(--forest)"
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeOpacity="0.55"
      />
      <ellipse
        cx="38"
        cy="54"
        rx="16"
        ry="7"
        transform="rotate(-38 38 54)"
        fill="var(--sage)"
        fillOpacity="0.5"
        stroke="var(--forest)"
        strokeOpacity="0.45"
      />
      <ellipse
        cx="68"
        cy="30"
        rx="14"
        ry="6"
        transform="rotate(-18 68 30)"
        fill="var(--sage)"
        fillOpacity="0.42"
        stroke="var(--forest)"
        strokeOpacity="0.4"
      />
      <ellipse
        cx="22"
        cy="82"
        rx="12"
        ry="5.5"
        transform="rotate(-55 22 82)"
        fill="var(--sage)"
        fillOpacity="0.45"
      />
      <circle cx="48" cy="24" r="5" fill="var(--terracotta)" fillOpacity="0.62" />
      <circle cx="48" cy="24" r="2" fill="var(--mustard)" />
      <circle cx="24" cy="44" r="4" fill="var(--mustard)" fillOpacity="0.7" />
      <circle cx="88" cy="14" r="3.5" fill="var(--terracotta)" fillOpacity="0.52" />
    </svg>
  );
}

export type NavTab = "home" | "map" | "family" | "settings";

/** Cohesive bottom navigation bar matching the reference design */
export function BottomNav({ active, dark = false }: { active: NavTab; dark?: boolean }) {
  const items: Array<{
    id: NavTab;
    label: string;
    to: "/stories" | "/constellation" | "/explorer" | "/settings";
    icon: typeof Home;
  }> = [
    { id: "home", label: "Home", to: "/stories", icon: Home },
    { id: "map", label: "Map", to: "/constellation", icon: Sparkles },
    { id: "family", label: "Family", to: "/explorer", icon: Users },
    { id: "settings", label: "Settings", to: "/settings", icon: Settings },
  ];

  return (
    <nav
      aria-label="Primary navigation"
      className={cn(
        "sticky bottom-0 z-30 mt-auto grid grid-cols-4 border-t px-2 pt-2 pb-[max(0.65rem,env(safe-area-inset-bottom))] backdrop-blur-md",
        dark
          ? "border-primary-foreground/15 bg-twilight-deep/90 text-primary-foreground/75"
          : "border-border/75 bg-parchment/95 text-muted-foreground",
      )}
    >
      {items.map((item) => {
        const Icon = item.icon;
        const isActive = active === item.id;
        return (
          <Link
            key={item.id}
            to={item.to}
            className={cn(
              "flex min-h-[48px] flex-col items-center justify-center gap-1 rounded-xl transition-colors",
              isActive
                ? dark
                  ? "text-mustard font-medium"
                  : "text-forest font-medium"
                : dark
                  ? "hover:text-primary-foreground"
                  : "hover:text-foreground",
            )}
          >
            <Icon className={cn("h-5 w-5", isActive && "stroke-[2.2]")} />
            <span className="text-[11px] tracking-wide">{item.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}