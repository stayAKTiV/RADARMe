/**
 * RADAR Billboard — modular feed adapter.
 * =======================================
 *
 * Each item carries a stable id, content type, title, description, optional
 * artwork, a validated destination, publication timestamp, source, active
 * flag, display priority, optional expiry and verification status.
 *
 * Sources are explicit about their truthfulness:
 *  - `catalogue`  — the authoritative service catalogue (live data)
 *  - `articles`   — the repository's articles service (currently seed-backed → demo)
 *  - `community`  — the repository's community service (currently seed-backed → demo)
 *  - `advertising`— approved, active campaigns only
 *
 * Nothing here fabricates live activity: seed-backed sources are labelled
 * `demo` and the UI shows that label.
 */

import { SERVICE_CATALOGUE } from "./catalog";
import { articlesService } from "@/services/articles.service";
import { communityService } from "@/services/community.service";

export type FeedContentType =
  | "article"
  | "release"
  | "artist"
  | "community"
  | "mention"
  | "service"
  | "campaign"
  | "advertisement"
  | "distribution"
  | "radarkit"
  | "notice";

export type FeedSource = "catalogue" | "articles" | "community" | "advertising";

export interface FeedItem {
  id: string;
  type: FeedContentType;
  title: string;
  description: string;
  artwork?: string;
  /** Validated internal route or https URL. */
  destination: string;
  publishedAt: string;
  source: FeedSource;
  /** True when the source is seed/demo data rather than a live connection. */
  demo: boolean;
  active: boolean;
  priority: number;
  expiresAt?: string;
  verified: boolean;
}

export interface AdCampaign {
  id: string;
  advertiser: string;
  title: string;
  description: string;
  creativeUrl?: string;
  destinationUrl: string;
  startsAt: string;
  endsAt: string;
  priority: number;
  active: boolean;
  placement: "billboard";
  approvalStatus: "approved" | "pending" | "rejected";
  impressions: number;
  clicks: number;
}

/** Only https destinations are allowed for external links. */
export function isSafeDestination(url: string): boolean {
  if (url.startsWith("/") && !url.startsWith("//")) return true;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:";
  } catch {
    return false;
  }
}

/** Approved, active, in-window campaigns only. */
export function activeAds(ads: AdCampaign[], now: Date = new Date()): AdCampaign[] {
  const t = now.getTime();
  return ads
    .filter(
      (a) =>
        a.active &&
        a.approvalStatus === "approved" &&
        a.placement === "billboard" &&
        Date.parse(a.startsAt) <= t &&
        Date.parse(a.endsAt) >= t &&
        isSafeDestination(a.destinationUrl),
    )
    .sort((a, b) => b.priority - a.priority);
}

export function adToFeedItem(ad: AdCampaign): FeedItem {
  return {
    id: `ad:${ad.id}`,
    type: "advertisement",
    title: ad.title,
    description: ad.description,
    artwork: ad.creativeUrl,
    destination: ad.destinationUrl,
    publishedAt: ad.startsAt,
    source: "advertising",
    demo: false,
    active: true,
    priority: ad.priority,
    expiresAt: ad.endsAt,
    verified: true,
  };
}

/** Service items from the authoritative catalogue. */
export function serviceFeedItems(): FeedItem[] {
  return SERVICE_CATALOGUE.filter((s) => s.category === "campaign").map((s) => ({
    id: `service:${s.id}`,
    type: "service",
    title: s.name,
    description: s.description,
    destination: `/market?service=${encodeURIComponent(s.id)}`,
    publishedAt: "2026-01-01T00:00:00.000Z",
    source: "catalogue",
    demo: false,
    active: true,
    priority: 60,
    verified: true,
  }));
}

/**
 * Build the billboard feed from the connected sources. Seed-backed services
 * are marked `demo: true` so the UI can label them honestly.
 */
export async function buildBillboardFeed(
  ads: AdCampaign[] = [],
  now: Date = new Date(),
): Promise<FeedItem[]> {
  const items: FeedItem[] = [];

  try {
    const articles = await articlesService.list({ limit: 6 });
    for (const a of articles) {
      items.push({
        id: `article:${a.id}`,
        type: "article",
        title: a.title,
        description: a.excerpt,
        destination: `/network/articles`,
        publishedAt: a.publishedAt,
        source: "articles",
        demo: true,
        active: true,
        priority: 50,
        verified: false,
      });
    }
  } catch {
    // Source unavailable — skip silently; the billboard still shows other items.
  }

  try {
    const posts = await communityService.listPosts();
    for (const p of posts.slice(0, 4)) {
      items.push({
        id: `community:${p.id}`,
        type: "community",
        title: p.authorName,
        description: p.body,
        destination: `/motherland/feed`,
        publishedAt: p.createdAt,
        source: "community",
        demo: true,
        active: true,
        priority: 30,
        verified: false,
      });
    }
  } catch {
    // Source unavailable.
  }

  items.push(...serviceFeedItems());
  items.push(...activeAds(ads, now).map(adToFeedItem));

  const t = now.getTime();
  return items
    .filter((i) => i.active && (!i.expiresAt || Date.parse(i.expiresAt) >= t))
    .filter((i) => isSafeDestination(i.destination))
    .sort((a, b) => b.priority - a.priority || (a.publishedAt < b.publishedAt ? 1 : -1));
}
