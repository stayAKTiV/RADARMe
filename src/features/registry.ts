/**
 * RADARMe — Feature Registry
 * ==========================
 *
 * The single place a new build/feature is declared. Adding a feature should
 * touch its own folder plus ONE entry in `FEATURES` below — never AppShell,
 * never the service worker, never the cache preloader.
 *
 * What a feature declares
 * -----------------------
 *  - `id`        stable slug, used as a React key and in tests
 *  - `label`     human label (nav + accessible name)
 *  - `route`     the in-app path it opens (must exist in src/routes)
 *  - `nav`       whether it appears in the Studio menu, and its icon
 *  - `precache`  same-origin URLs to warm for this feature
 *  - `status`    truthfulness contract — see config/environment/types.ts
 *
 * Consumers
 * ---------
 *  - `src/components/layout/AppShell.tsx` renders the Studio menu from
 *    `navFeatures()`.
 *  - `src/lib/appCache.ts` builds its room-media map from `precacheMap()`.
 *
 * Both derive, so neither needs editing when a feature is added.
 *
 * See docs/ADDING_A_BUILD.md for the full walkthrough.
 */

import type { EnvironmentStatus } from "@/config/environment/types";

/** Icons are named, not imported, so this module stays free of React. */
export type FeatureIcon = "search" | "profile" | "settings" | "compass" | "grid";

export interface FeatureDefinition {
  /** Stable slug. Lowercase, hyphenated. */
  id: string;
  /** Human label shown in the Studio menu and used as the accessible name. */
  label: string;
  /** In-app route this feature opens. Must have a file in src/routes. */
  route: string;
  /** Show in the Studio menu? */
  nav: boolean;
  /** Icon key resolved by AppShell. */
  icon?: FeatureIcon;
  /** Accessible name for the nav button. Falls back to `label`. */
  ariaLabel?: string;
  /** Same-origin URLs to warm when the feature is opened. */
  precache?: string[];
  /** Truthfulness status. Never present `foundation` as `live`. */
  status: EnvironmentStatus;
  /** One-line description, used in docs and the assistant. */
  description: string;
}

/**
 * The registry. Order here is the order the Studio menu renders.
 *
 * A feature that is not listed here still works if it has a route file — it
 * simply has no nav entry and no precache warming. Listing it is what makes it
 * a first-class part of the shell.
 */
export const FEATURES: FeatureDefinition[] = [
  {
    id: "search",
    label: "Search",
    route: "/search",
    nav: true,
    icon: "search",
    ariaLabel: "Search studio",
    status: "foundation",
    description: "Global search across the studio.",
  },
  {
    id: "profile",
    label: "Profile",
    route: "/profile",
    nav: true,
    icon: "profile",
    ariaLabel: "Artist profile",
    status: "foundation",
    description: "Artist profile and account surface.",
  },
  {
    id: "settings",
    label: "Settings",
    route: "/settings",
    nav: true,
    icon: "settings",
    ariaLabel: "Studio settings",
    status: "foundation",
    description: "Studio settings, theme and the install guide.",
  },
  {
    id: "remradar",
    label: "remRADAR",
    route: "/remradar",
    nav: false,
    status: "live",
    description: "The remRADAR official media portfolio.",
  },
  {
    id: "radarmusic",
    label: "RADARMusic",
    route: "/radarmusic",
    nav: false,
    status: "foundation",
    precache: [
      "/media/radarmusic/radar-moon-landing.png",
      "/media/radarmusic/radar-moon-ticker.png",
    ],
    description: "The public celestial music room.",
  },
  {
    id: "radarroom",
    label: "The RADARRoom",
    route: "/media",
    nav: false,
    status: "foundation",
    precache: [
      "/media/framer-home/ticker-logo-01.png",
      "/media/framer-home/ticker-logo-02.png",
      "/media/framer-home/ticker-logo-03.png",
    ],
    description: "The retro lounge: television, vinyl, ticker wall.",
  },
  {
    id: "radarstore",
    label: "RADARStore",
    route: "/market",
    nav: false,
    status: "foundation",
    precache: ["/media/brand/stay-aktiv-mark.webp"],
    description: "The premium showroom.",
  },
  {
    id: "radarhub",
    label: "RADAR Hub",
    route: "/hub",
    nav: false,
    status: "foundation",
    precache: ["/media/brand/stay-aktiv-mark.webp"],
    description: "Submissions, pitching and opportunities.",
  },
  {
    id: "motherland",
    label: "MotherLand",
    route: "/motherland",
    nav: false,
    status: "foundation",
    precache: ["/media/brand/stay-aktiv-mark.webp"],
    description: "The community and membership world.",
  },
  {
    id: "distribution",
    label: "Distribution",
    route: "/distribution",
    nav: false,
    status: "foundation",
    precache: ["/media/brand/stay-aktiv-mark.webp"],
    description: "The restricted professional studio.",
  },
];

/** Features that render in the Studio menu, in registry order. */
export function navFeatures(): FeatureDefinition[] {
  return FEATURES.filter((f) => f.nav);
}

/** Look up a feature by id. */
export function getFeature(id: string): FeatureDefinition | undefined {
  return FEATURES.find((f) => f.id === id);
}

/** Look up a feature by the route it owns. */
export function featureForRoute(route: string): FeatureDefinition | undefined {
  return FEATURES.find((f) => f.route === route);
}

/**
 * Route → precache URLs, for the cache preloader. Only features that declare
 * `precache` appear, so the map stays small.
 */
export function precacheMap(): Record<string, string[]> {
  const map: Record<string, string[]> = {};
  for (const feature of FEATURES) {
    if (feature.precache && feature.precache.length > 0) {
      map[feature.route] = feature.precache;
    }
  }
  return map;
}

/** Every precache URL across all features, de-duplicated. */
export function allPrecacheUrls(): string[] {
  return [...new Set(FEATURES.flatMap((f) => f.precache ?? []))];
}
