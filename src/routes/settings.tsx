import { createFileRoute, Link } from "@tanstack/react-router";
import {
  ArrowLeft,
  Moon,
  Sun,
  Bell,
  Shield,
  Globe2,
  HelpCircle,
  Info,
  Smartphone,
  Share,
  Plus,
  Download,
} from "lucide-react";
import { useEffect, useState } from "react";
import { Card, Button } from "@/components/radar";
import { useTheme } from "@/lib/theme";
import { useAuth } from "@/lib/auth";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

function useInstallState() {
  const [promptEvent, setPromptEvent] = useState<BeforeInstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState(false);
  const [platform, setPlatform] = useState<"ios" | "android" | "desktop">("desktop");

  useEffect(() => {
    const ua = navigator.userAgent;
    const isIOS =
      /iPad|iPhone|iPod/.test(ua) ||
      (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    const isAndroid = /Android/.test(ua);
    setPlatform(isIOS ? "ios" : isAndroid ? "android" : "desktop");

    const standalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      (navigator as Navigator & { standalone?: boolean }).standalone === true;
    setInstalled(standalone);

    const onPrompt = (event: Event) => {
      event.preventDefault();
      setPromptEvent(event as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      setInstalled(true);
      setPromptEvent(null);
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  const install = async () => {
    if (!promptEvent) return;
    await promptEvent.prompt();
    const choice = await promptEvent.userChoice;
    if (choice.outcome === "accepted") setInstalled(true);
    setPromptEvent(null);
  };

  return { promptEvent, installed, platform, install };
}

export const Route = createFileRoute("/settings")({
  head: () => ({
    meta: [
      { title: "Settings — RADARMe" },
      { name: "description", content: "Configure your RADARMe experience." },
    ],
  }),
  component: SettingsPage,
});

function SettingsPage() {
  const { theme, mode, setMode, toggle } = useTheme();
  const { signOut } = useAuth();
  const dark = theme === "dark";
  const { promptEvent, installed, platform, install } = useInstallState();

  return (
    <div className="space-y-6 pt-2">
      <div className="flex items-center gap-3">
        <Link
          to="/profile"
          aria-label="Back"
          className="grid h-10 w-10 place-items-center rounded-full bg-surface-2 text-muted-foreground hover:text-foreground hairline"
        >
          <ArrowLeft size={18} />
        </Link>
        <div>
          <p className="text-[11px] uppercase tracking-[0.28em] text-muted-foreground">Settings</p>
          <h1 className="font-display text-2xl font-semibold leading-tight">Preferences</h1>
        </div>
      </div>

      <Group label="Appearance & Hallway Daylight">
        <li>
          <button
            type="button"
            onClick={toggle}
            className="flex w-full items-center gap-3 px-4 py-3.5 text-left transition-colors hover:bg-surface-2"
          >
            <span className="grid h-9 w-9 place-items-center rounded-full bg-surface-2 text-gold">
              {dark ? <Moon size={16} /> : <Sun size={16} />}
            </span>
            <span className="flex-1">
              <span className="block text-sm font-medium">Studio Lighting</span>
              <span className="block text-xs text-muted-foreground">
                {mode === "system"
                  ? `Synced with device (${dark ? "Night" : "Day"})`
                  : dark
                    ? "Night Studio"
                    : "Daylight Studio"}{" "}
                — tap to switch
              </span>
            </span>
            <span
              className={[
                "relative h-6 w-11 rounded-full transition-colors",
                dark ? "bg-gold" : "bg-surface-2 hairline",
              ].join(" ")}
              aria-hidden
            >
              <span
                className={[
                  "absolute top-0.5 h-5 w-5 rounded-full bg-background transition-transform",
                  dark ? "translate-x-[22px]" : "translate-x-0.5",
                ].join(" ")}
              />
            </span>
          </button>
        </li>
        <li className="flex items-center justify-between gap-2 px-4 py-3">
          <span className="text-xs text-muted-foreground">Screen mode source</span>
          <div className="flex items-center gap-1.5">
            {(["system", "light", "dark"] as const).map((opt) => (
              <button
                key={opt}
                type="button"
                onClick={() => setMode(opt)}
                aria-pressed={mode === opt}
                className={[
                  "rounded-full px-3 py-1.5 text-[11px] font-medium uppercase tracking-[0.1em] transition-colors",
                  mode === opt
                    ? "bg-foreground text-background"
                    : "bg-surface-2 text-muted-foreground hover:text-foreground",
                ].join(" ")}
              >
                {opt === "system" ? "Device" : opt === "light" ? "Day" : "Night"}
              </button>
            ))}
          </div>
        </li>
      </Group>

      <Group label="System">
        <Row icon={<Bell size={16} />} label="Notifications" hint="Push, email, in-app" />
        <Row icon={<Shield size={16} />} label="Privacy & security" hint="Data controls" />
        <Row icon={<Globe2 size={16} />} label="Language & region" hint="English (default)" />
      </Group>

      <InstallGuide
        installed={installed}
        platform={platform}
        canPrompt={Boolean(promptEvent)}
        onInstall={install}
      />

      <Group label="Support">
        <Row icon={<HelpCircle size={16} />} label="Help center" hint="Guides & FAQs" />
        <Row icon={<Info size={16} />} label="About RADARMe" hint="v0.1 · Foundation" />
      </Group>

      <Button variant="ghost" className="w-full" onClick={() => signOut()}>
        Sign out
      </Button>

      <p className="pb-4 text-center text-[11px] text-muted-foreground">
        RADARMe by RADARCharts by REM
      </p>
    </div>
  );
}

function InstallGuide({
  installed,
  platform,
  canPrompt,
  onInstall,
}: {
  installed: boolean;
  platform: "ios" | "android" | "desktop";
  canPrompt: boolean;
  onInstall: () => void;
}) {
  const steps =
    platform === "ios"
      ? [
          "Open radarme.onrender.com in Safari (not Chrome — iOS only installs from Safari).",
          "Tap the Share button in the toolbar.",
          "Scroll down and tap Add to Home Screen.",
          "Tap Add. RADARMe opens full-screen, without the browser bars.",
        ]
      : platform === "android"
        ? [
            "Open radarme.onrender.com in Chrome.",
            "Tap the ⋮ menu in the top-right.",
            "Tap Install app (or Add to Home screen).",
            "Confirm. RADARMe opens full-screen from your home screen.",
          ]
        : [
            "Open radarme.onrender.com in Chrome or Edge.",
            "Click the install icon in the address bar, or the button below.",
            "Confirm. RADARMe opens in its own window.",
          ];

  return (
    <Group label="Install RADARMe">
      <li className="px-4 py-3.5">
        <div className="flex items-start gap-3">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-surface-2 text-gold">
            <Smartphone size={16} />
          </span>
          <div className="flex-1">
            <p className="text-sm font-medium">
              {installed ? "Installed on this device" : "Add RADARMe to your home screen"}
            </p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {installed
                ? "You are running the installed app. It opens full-screen and works offline."
                : "Runs full-screen like a native app, and keeps the hallway available offline."}
            </p>
          </div>
        </div>

        {!installed && (
          <ol className="mt-3 space-y-2">
            {steps.map((step, index) => (
              <li key={step} className="flex gap-2.5 text-xs text-muted-foreground">
                <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-surface-2 text-[10px] font-semibold text-foreground">
                  {index + 1}
                </span>
                <span className="pt-0.5 leading-relaxed">{step}</span>
              </li>
            ))}
          </ol>
        )}

        {!installed && canPrompt && (
          <Button className="mt-3 w-full" onClick={onInstall}>
            <Download size={15} className="mr-2" aria-hidden />
            Install RADARMe
          </Button>
        )}

        {!installed && platform === "ios" && (
          <p className="mt-3 flex items-center gap-1.5 text-[11px] text-muted-foreground">
            <Share size={12} aria-hidden /> Look for the Share icon at the bottom of Safari.
            <Plus size={12} aria-hidden /> Then “Add to Home Screen”.
          </p>
        )}
      </li>
    </Group>
  );
}

function Group({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <section className="space-y-2">
      <h2 className="text-xs font-medium uppercase tracking-[0.2em] text-muted-foreground">
        {label}
      </h2>
      <Card className="overflow-hidden p-0">
        <ul className="divide-y divide-[color:var(--hairline)]">{children}</ul>
      </Card>
    </section>
  );
}

function Row({ icon, label, hint }: { icon: React.ReactNode; label: string; hint: string }) {
  return (
    <li>
      <button
        type="button"
        className="flex w-full items-center gap-3 px-4 py-3.5 text-left transition-colors hover:bg-surface-2"
      >
        <span className="grid h-9 w-9 place-items-center rounded-full bg-surface-2 text-gold">
          {icon}
        </span>
        <span className="flex-1">
          <span className="block text-sm font-medium">{label}</span>
          <span className="block text-xs text-muted-foreground">{hint}</span>
        </span>
      </button>
    </li>
  );
}
