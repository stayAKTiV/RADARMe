/**
 * RADARCharts Official Service Rate Card — single authoritative catalogue.
 * ========================================================================
 *
 * Source: RADARCharts_Official_Rate_Card.html (supplied by the project owner).
 * All prices are USD-denominated integer cents. Coin equivalents are derived
 * from `usdCentsToCoinMilli` — never hardcoded per item.
 *
 * Commercial restrictions carried from the rate card:
 *  - Media spend and third-party costs are separate.
 *  - No guarantee of playlist inclusion, streams, radio/TV, followers or charts.
 *  - Custom-quote services have no fixed price until an approved USD quote exists.
 */

import { usdCentsToCoinMilli } from "./coins";

export type ServiceCategory =
  | "campaign"
  | "editorial"
  | "strategy"
  | "brand"
  | "creative"
  | "campaign-management"
  | "paid-media"
  | "playlisting"
  | "infrastructure";

export type ServicePricing =
  { kind: "fixed"; usdCents: number } | { kind: "from"; usdCents: number } | { kind: "custom" };

export interface ServiceItem {
  /** Stable identifier — used in orders, ledger entries and tests. */
  id: string;
  name: string;
  description: string;
  category: ServiceCategory;
  pricing: ServicePricing;
  /** Derived coin cost in milli-coins; null for custom-quote services. */
  coinMilli: number | null;
  /** Short eligibility / scope note. */
  eligibility: string;
  /** True when the service requires a custom quotation. */
  customQuote: boolean;
}

export const CATEGORY_LABELS: Record<ServiceCategory, string> = {
  campaign: "Campaign packages",
  editorial: "Editorial & discovery",
  strategy: "Strategy & consultation",
  brand: "Brand development",
  creative: "Creative production",
  "campaign-management": "Campaign management",
  "paid-media": "Paid media",
  playlisting: "Playlisting · broadcast · media",
  infrastructure: "Artist infrastructure & support",
};

function fixed(
  id: string,
  name: string,
  description: string,
  category: ServiceCategory,
  usdCents: number,
  eligibility: string,
): ServiceItem {
  return {
    id,
    name,
    description,
    category,
    pricing: { kind: "fixed", usdCents },
    coinMilli: usdCentsToCoinMilli(usdCents),
    eligibility,
    customQuote: false,
  };
}

function from(
  id: string,
  name: string,
  description: string,
  category: ServiceCategory,
  usdCents: number,
  eligibility: string,
): ServiceItem {
  return {
    id,
    name,
    description,
    category,
    pricing: { kind: "from", usdCents },
    coinMilli: usdCentsToCoinMilli(usdCents),
    eligibility,
    customQuote: false,
  };
}

function custom(
  id: string,
  name: string,
  description: string,
  category: ServiceCategory,
  eligibility: string,
): ServiceItem {
  return {
    id,
    name,
    description,
    category,
    pricing: { kind: "custom" },
    coinMilli: null,
    eligibility,
    customQuote: true,
  };
}

export const SERVICE_CATALOGUE: readonly ServiceItem[] = [
  // ---- Campaign packages ----
  fixed(
    "campaign-signal",
    "RADAR SIGNAL",
    "A focused introduction for an artist or release that needs a first visibility push.",
    "campaign",
    4900,
    "One campaign · release announcement feature, social feature, release link presentation, basic campaign direction.",
  ),
  fixed(
    "campaign-momentum",
    "RADAR MOMENTUM",
    "A coordinated push for artists ready to build consistency around a release.",
    "campaign",
    12900,
    "7-day campaign · everything in Signal, 3 creative assets, 7-day social management, strategy consultation.",
  ),
  fixed(
    "campaign-breakthrough",
    "RADAR BREAKTHROUGH",
    "A broader campaign for a priority release, artist story or growth moment.",
    "campaign",
    29900,
    "14-day campaign · everything in Momentum, ad setup and management, 2 strategy consultations, report.",
  ),
  from(
    "campaign-takeover",
    "RADAR TAKEOVER",
    "A custom multi-channel campaign built around the artist, audience and ambition.",
    "campaign",
    59900,
    "Custom scope · starting estimate. Third-party placements scoped separately.",
  ),

  // ---- Individual services ----
  fixed(
    "release-announcement",
    "Release announcement",
    "A release-led introduction across the RADAR editorial/social ecosystem.",
    "editorial",
    1200,
    "Release details and links; editorial suitability check; publication confirmation.",
  ),
  fixed(
    "social-feature",
    "Social feature",
    "A focused social post introducing an artist, release or milestone.",
    "editorial",
    1500,
    "One agreed feature format; caption and asset review; publication confirmation.",
  ),
  fixed(
    "artist-profile",
    "Artist profile",
    "A written artist introduction designed to improve discoverability and context.",
    "editorial",
    2500,
    "Artist information review; profile write-up; editorial publication consideration.",
  ),
  fixed(
    "release-strategy-review",
    "Release strategy review",
    "Practical feedback on release positioning, rollout and priorities.",
    "strategy",
    2500,
    "Release-readiness review; positioning recommendations; action checklist.",
  ),
  fixed(
    "consultation-30",
    "Consultation — 30 minutes",
    "A focused session for one defined artist or campaign challenge.",
    "strategy",
    2000,
    "Pre-session goal capture; 30-minute discussion; recommended next steps.",
  ),
  fixed(
    "consultation-60",
    "Consultation — 60 minutes",
    "A deeper session for artist development, positioning or campaign planning.",
    "strategy",
    3500,
    "Pre-session review; 60-minute discussion; written action priorities.",
  ),
  fixed(
    "artist-brand-audit",
    "Artist brand audit",
    "Review of identity, positioning, public footprint and brand consistency.",
    "brand",
    5000,
    "Identity and positioning review; digital presence assessment; priority recommendations.",
  ),
  fixed(
    "epk-review",
    "EPK review",
    "Review of an existing electronic press kit for clarity and completeness.",
    "brand",
    2500,
    "Content and structure review; missing-information checklist; improvement notes.",
  ),
  fixed(
    "epk-development",
    "EPK development",
    "A structured artist press kit assembled from supplied and verified materials.",
    "brand",
    7500,
    "Artist bio and positioning; career highlights and links; press-ready EPK document.",
  ),
  fixed(
    "creative-single",
    "Single creative asset",
    "One agreed promotional visual asset using supplied brand materials.",
    "creative",
    2000,
    "One static creative; one agreed format; one revision round.",
  ),
  fixed(
    "creative-pack-3",
    "Three-piece creative pack",
    "A compact visual set for a release or campaign announcement.",
    "creative",
    4500,
    "Three coordinated assets; one visual direction; one revision round.",
  ),
  fixed(
    "campaign-planning",
    "Campaign planning",
    "A practical rollout plan aligned to the release date and campaign objective.",
    "campaign-management",
    5000,
    "Campaign objective and audience; timeline and channel plan; recommended content sequence.",
  ),
  fixed(
    "social-campaign-7",
    "Seven-day social campaign",
    "Coordinated social campaign management for one release or artist moment.",
    "campaign-management",
    7500,
    "7-day content schedule; publishing/coordination scope; completion summary.",
  ),
  fixed(
    "social-campaign-14",
    "Fourteen-day social campaign",
    "A longer social campaign with room for iteration and follow-through.",
    "campaign-management",
    12500,
    "14-day content schedule; campaign coordination; performance summary.",
  ),
  fixed(
    "meta-ads",
    "Meta Ads setup/management",
    "Campaign setup and management for eligible Meta placements.",
    "paid-media",
    3500,
    "Campaign setup; audience and objective configuration; basic optimisation/report. Media spend separate.",
  ),
  fixed(
    "youtube-ads",
    "YouTube Ads setup/management",
    "Campaign setup and management for eligible YouTube placements.",
    "paid-media",
    3500,
    "Campaign setup; audience and objective configuration; basic optimisation/report. Media spend separate.",
  ),
  from(
    "playlist-pitching",
    "Playlist pitching",
    "Pitching to a target list of curators. Final pricing depends on target list, scope, research and reporting.",
    "playlisting",
    3500,
    "Starts at $35. Never below $35. Playlist inclusion is never guaranteed.",
  ),

  // ---- Custom quotation services ----
  custom(
    "portfolio-website",
    "Portfolio website development",
    "Design and development of an artist-owned digital home presenting music, story, identity, releases and links.",
    "infrastructure",
    "Scoped before a quote is issued. Final coin value calculated only after an approved USD quotation.",
  ),
  custom(
    "artist-store-development",
    "Artist store development",
    "Planning, setup or development support for artist stores, merchandise pages and digital storefronts.",
    "infrastructure",
    "Scope depends on platform and commerce requirements. Quoted after review.",
  ),
  custom(
    "store-troubleshooting",
    "Store troubleshooting",
    "Investigation and troubleshooting for existing artist stores, broken pages, display issues and operational faults.",
    "infrastructure",
    "Quoted after initial issue review.",
  ),
  custom(
    "platform-admin",
    "Platform administration requests",
    "Practical assistance with agreed artist-platform updates, content changes, catalogue administration and housekeeping.",
    "infrastructure",
    "Based on access, complexity and time required. Quoted after request and access review.",
  ),
  custom(
    "website-maintenance",
    "Website updates & maintenance",
    "Content updates, page corrections, link maintenance and agreed improvements to an existing artist website.",
    "infrastructure",
    "One-off task or recurring support scope. Quoted after website review.",
  ),
];

export const SERVICE_BY_ID: ReadonlyMap<string, ServiceItem> = new Map(
  SERVICE_CATALOGUE.map((s) => [s.id, s]),
);

export function getService(id: string): ServiceItem | null {
  return SERVICE_BY_ID.get(id) ?? null;
}

/** Services grouped by category, in catalogue order. */
export function servicesByCategory(): Array<{ category: ServiceCategory; items: ServiceItem[] }> {
  const order: ServiceCategory[] = [
    "campaign",
    "editorial",
    "strategy",
    "brand",
    "creative",
    "campaign-management",
    "paid-media",
    "playlisting",
    "infrastructure",
  ];
  return order
    .map((category) => ({
      category,
      items: SERVICE_CATALOGUE.filter((s) => s.category === category),
    }))
    .filter((g) => g.items.length > 0);
}

/** Commercial restrictions shown alongside the catalogue. */
export const COMMERCIAL_RESTRICTIONS = [
  "Media spend is separate from service fees.",
  "Third-party costs are separate unless stated in a written quote.",
  "Playlist inclusion, streams, radio/TV placement, followers and chart positions are never guaranteed.",
  "Custom-quote services are priced only after an approved USD quotation.",
] as const;
