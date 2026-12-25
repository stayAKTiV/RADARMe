import "@tanstack/react-start/server-only";

import type { InstagramFeedResponse, InstagramPost } from "./instagramFeed";

/**
 * Instagram Graph API — server side.
 *
 * Reads the access token from the environment:
 *   INSTAGRAM_ACCESS_TOKEN  (required to go live)
 *   INSTAGRAM_USER_ID       (optional; defaults to "me")
 *   INSTAGRAM_GRAPH_VERSION (optional; defaults to v21.0)
 *
 * Works on Node (`process.env`) and Cloudflare Workers (`globalThis.__env__`,
 * with nodejs_compat also mirrored onto process.env). The token is never
 * logged and never returned to the client.
 */

const CACHE_TTL_MS = 10 * 60 * 1000;
const MAX_POSTS = 12;

let cache: { at: number; value: InstagramFeedResponse } | undefined;

function readEnv(name: string): string | undefined {
  const fromProcess = typeof process !== "undefined" ? process.env?.[name]?.trim() : undefined;
  if (fromProcess) return fromProcess;
  const g = globalThis as { __env__?: Record<string, unknown> };
  const fromBinding = g.__env__?.[name];
  return typeof fromBinding === "string" && fromBinding.trim() ? fromBinding.trim() : undefined;
}

export function instagramConfigured(): boolean {
  return Boolean(readEnv("INSTAGRAM_ACCESS_TOKEN"));
}

interface GraphMedia {
  id?: string;
  caption?: string;
  media_type?: string;
  media_url?: string;
  thumbnail_url?: string;
  permalink?: string;
  timestamp?: string;
}

export async function getInstagramFeed(): Promise<InstagramFeedResponse> {
  const token = readEnv("INSTAGRAM_ACCESS_TOKEN");
  if (!token) {
    return { configured: false, source: "fallback", posts: [] };
  }

  if (cache && Date.now() - cache.at < CACHE_TTL_MS) return cache.value;

  const userId = readEnv("INSTAGRAM_USER_ID") || "me";
  const version = readEnv("INSTAGRAM_GRAPH_VERSION") || "v21.0";
  const fields = "id,caption,media_type,media_url,thumbnail_url,permalink,timestamp";
  const url =
    `https://graph.instagram.com/${encodeURIComponent(version)}/${encodeURIComponent(userId)}/media` +
    `?fields=${fields}&limit=${MAX_POSTS}&access_token=${encodeURIComponent(token)}`;

  try {
    const res = await fetch(url, { headers: { accept: "application/json" } });
    if (!res.ok) {
      // Do not echo the upstream body: it can contain the token in error text.
      const value: InstagramFeedResponse = {
        configured: true,
        source: "fallback",
        posts: [],
        error: `instagram_http_${res.status}`,
      };
      cache = { at: Date.now(), value };
      return value;
    }
    const json = (await res.json()) as { data?: GraphMedia[] };
    const posts: InstagramPost[] = (json.data ?? [])
      .map((m) => ({
        id: String(m.id ?? ""),
        caption: String(m.caption ?? ""),
        mediaType: String(m.media_type ?? "IMAGE"),
        imageUrl: String(m.thumbnail_url || m.media_url || ""),
        permalink: String(m.permalink ?? ""),
        timestamp: String(m.timestamp ?? ""),
      }))
      .filter((p) => p.id && p.imageUrl);

    const value: InstagramFeedResponse = {
      configured: true,
      source: posts.length > 0 ? "instagram" : "fallback",
      posts,
    };
    cache = { at: Date.now(), value };
    return value;
  } catch {
    const value: InstagramFeedResponse = {
      configured: true,
      source: "fallback",
      posts: [],
      error: "instagram_unreachable",
    };
    cache = { at: Date.now(), value };
    return value;
  }
}

/** Test hook: clear the in-memory cache. */
export function clearInstagramCache() {
  cache = undefined;
}
