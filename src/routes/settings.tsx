import { createFileRoute, Link } from "@tanstack/react-router";
import { ChevronLeft, ChevronRight, Lock, Users } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { BottomNav, StorybookShell } from "@/components/StorybookChrome";
import { Switch } from "@/components/ui/switch";
import { useStorybook } from "@/lib/storybook-store";

const STORYTELLER_LANGUAGES = ["Auto Detect", "Kannada", "Hindi", "Tamil", "Telugu", "English"] as const;

export const Route = createFileRoute("/settings")({
  head: () => ({
    meta: [
      { title: "Settings — Yaadein" },
      {
        name: "description",
        content: "Language preferences, elder-friendly playback options, and family privacy.",
      },
      { property: "og:title", content: "Settings — Yaadein" },
      {
        property: "og:description",
        content: "Language preferences, elder-friendly playback options, and family privacy.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: SettingsScreen,
});

function SettingsScreen() {
  const { settings, updateSettings } = useStorybook();
  const [openInfo, setOpenInfo] = useState<"sharing" | "privacy" | null>(null);

  return (
    <StorybookShell>
      {/* Header */}
      <header className="grid grid-cols-[40px_1fr_40px] items-center px-4 pt-5 pb-3">
        <Link
          to="/stories"
          aria-label="Back to My Stories"
          className="flex h-10 w-10 items-center justify-center rounded-full text-forest hover:bg-parchment-deep"
        >
          <ChevronLeft className="h-6 w-6" />
        </Link>
        <h1 className="text-center font-serif text-[28px] font-semibold text-ink">Settings</h1>
        <span aria-hidden="true" />
      </header>

      <main className="flex flex-1 flex-col px-5 pb-4">
        {/* Language Preferences */}
        <section aria-labelledby="lang-heading" className="space-y-3">
          <h2 id="lang-heading" className="text-sm font-semibold text-ink">
            Language
          </h2>

          <label className="storybook-card flex items-center justify-between rounded-xl px-4 py-3 text-sm">
            <span className="text-muted-foreground">New recording language hint</span>
            <select
              aria-label="New recording language hint"
              value={settings.selectedInputLanguage}
              onChange={(e) => {
                updateSettings({ selectedInputLanguage: e.target.value });
                toast.success(`Recording language hint set to ${e.target.value}`);
              }}
              className="bg-transparent font-medium text-ink focus:outline-none"
            >
              {STORYTELLER_LANGUAGES.map((lang) => (
                <option key={lang} value={lang}>
                  {lang}
                </option>
              ))}
            </select>
          </label>

          <p className="text-xs leading-relaxed text-muted-foreground">
            The hint applies to new recordings. Saved stories keep their own language. When a caption translation is available, you can switch between the original and English in the player.
          </p>
        </section>

        {/* Elder-friendly Playback Toggles */}
        <section aria-label="Playback preferences" className="mt-6 space-y-4">
          <div className="flex items-center justify-between">
            <label htmlFor="toggle-animations" className="text-sm font-medium text-ink">
              Gentle animations
            </label>
            <Switch
              id="toggle-animations"
              checked={settings.gentleAnimations}
              onCheckedChange={(checked) => updateSettings({ gentleAnimations: checked })}
            />
          </div>

          <div className="flex items-center justify-between">
            <label htmlFor="toggle-autoplay" className="text-sm font-medium text-ink">
              Auto-play bundled samples
            </label>
            <Switch
              id="toggle-autoplay"
              checked={settings.autoPlayStories}
              onCheckedChange={(checked) => updateSettings({ autoPlayStories: checked })}
            />
          </div>

          <div className="flex items-center justify-between">
            <label htmlFor="toggle-helper" className="text-sm font-medium text-ink">
              Family Helper Mode
            </label>
            <Switch
              id="toggle-helper"
              checked={settings.familyHelperMode}
              onCheckedChange={(checked) => updateSettings({ familyHelperMode: checked })}
            />
          </div>
        </section>

        {/* Menu Items */}
        <section aria-label="Family and privacy" className="mt-6 divide-y divide-border/70 border-y border-border/70">
          <button
            type="button"
            onClick={() => setOpenInfo(openInfo === "sharing" ? null : "sharing")}
            className="flex min-h-[48px] w-full items-center justify-between text-left text-sm font-medium text-ink"
          >
            <span className="flex items-center gap-2">
              <Users className="h-4 w-4 text-sage" />
              <span>Family sharing</span>
            </span>
            <ChevronRight className="h-4 w-4 text-muted-foreground" />
          </button>

          {openInfo === "sharing" && (
            <p className="py-3 text-xs leading-relaxed text-muted-foreground">
              Personal stories are stored in this browser. Family collections do not sync to other devices.
            </p>
          )}

          <button
            type="button"
            onClick={() => setOpenInfo(openInfo === "privacy" ? null : "privacy")}
            className="flex min-h-[48px] w-full items-center justify-between text-left text-sm font-medium text-ink"
          >
            <span className="flex items-center gap-2">
              <Lock className="h-4 w-4 text-sage" />
              <span>Privacy & Safety</span>
            </span>
            <ChevronRight className="h-4 w-4 text-muted-foreground" />
          </button>

          {openInfo === "privacy" && (
            <p className="py-3 text-xs leading-relaxed text-muted-foreground">
              Your original recordings are saved in this browser. When you request AI transcription or illustrations, the app sends the material needed for that request to the configured provider.
            </p>
          )}
        </section>

        {/* Sleeping Orange Cat Watercolor Illustration */}
        <div className="mt-auto flex justify-center pt-5">
          <img
            src="/illustrations/sleeping-cat.png"
            alt="Sleeping orange watercolor tabby cat"
            className="h-36 w-48 object-contain mix-blend-multiply [mask-image:radial-gradient(ellipse_at_center,black_54%,transparent_86%)]"
          />
        </div>
      </main>

      <BottomNav active="settings" />
    </StorybookShell>
  );
}