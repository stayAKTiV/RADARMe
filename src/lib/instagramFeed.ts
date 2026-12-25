/**
 * Instagram feed — shared types and client helpers.
 *
 * The passage social panel reads `/api/instagram`, which is served by
 * `src/routes/api.instagram.ts`. That route talks to the Instagram Graph API
 * with a token supplied through the `INSTAGRAM_ACCESS_TOKEN` environment
 * variable (never committed, never sent to the browser). When no token is
 * configured — or the API call fails — the route answers with
 * `{ configured: false, posts: [] }` and the panel keeps its static fallback.
 */

export interface InstagramPost {
  id: string;
  caption: string;
  mediaType: "IMAGE" | "VIDEO" | "CAROUSEL_ALBUM" | string;
  /** Still image to show on the panel (thumbnail for videos). */
  imageUrl: string;
  permalink: string;
  timestamp: string;
}

export interface InstagramFeedResponse {
  configured: boolean;
  source: "instagram" | "fallback";
  posts: InstagramPost[];
  /** Present only when the upstream call failed; never contains the token. */
  error?: string;
}

export const INSTAGRAM_FEED_ENDPOINT = "/api/instagram";

/** Fetch the live feed. Never throws — returns an empty fallback on any error. */
export async function fetchInstagramFeed(signal?: AbortSignal): Promise<InstagramFeedResponse> {
  try {
    const res = await fetch(INSTAGRAM_FEED_ENDPOINT, {
      signal,
      headers: { accept: "application/json" },
    });
    if (!res.ok) return { configured: false, source: "fallback", posts: [] };
    const data = (await res.json()) as Partial<InstagramFeedResponse>;
    const posts = Array.isArray(data.posts) ? data.posts.filter(isPost) : [];
    return {
      configured: Boolean(data.configured),
      source: data.source === "instagram" && posts.length > 0 ? "instagram" : "fallback",
      posts,
    };
  } catch {
    return { configured: false, source: "fallback", posts: [] };
  }
}

function isPost(value: unknown): value is InstagramPost {
  if (!value || typeof value !== "object") return false;
  const p = value as Record<string, unknown>;
  return typeof p.id === "string" && typeof p.imageUrl === "string" && p.imageUrl.length > 0;
}

/** Load an image for canvas drawing. Resolves null on CORS/network failure. */
export function loadFeedImage(url: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.decoding = "async";
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

/** Draw a post onto a 640×320 panel canvas: cover image, caption, handle. */
export function drawInstagramPost(
  ctx: CanvasRenderingContext2D,
  post: InstagramPost,
  image: HTMLImageElement | null,
  accent: string,
) {
  const W = 640;
  const H = 320;
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = "#0d0b0a";
  ctx.fillRect(0, 0, W, H);

  if (image && image.naturalWidth > 0) {
    // Cover-fit the image into the panel.
    const scale = Math.max(W / image.naturalWidth, H / image.naturalHeight);
    const dw = image.naturalWidth * scale;
    const dh = image.naturalHeight * scale;
    ctx.drawImage(image, (W - dw) / 2, (H - dh) / 2, dw, dh);
  } else {
    const g = ctx.createLinearGradient(0, 0, W, H);
    g.addColorStop(0, "#17131a");
    g.addColorStop(1, accent);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  }

  // Bottom scrim so the caption stays readable over any photo.
  const scrim = ctx.createLinearGradient(0, H * 0.45, 0, H);
  scrim.addColorStop(0, "rgba(5,7,12,0)");
  scrim.addColorStop(1, "rgba(5,7,12,0.88)");
  ctx.fillStyle = scrim;
  ctx.fillRect(0, H * 0.45, W, H * 0.55);

  ctx.fillStyle = accent;
  ctx.fillRect(28, H - 96, 44, 4);

  ctx.fillStyle = "#fff7e7";
  ctx.font = "700 22px system-ui, sans-serif";
  ctx.fillText("@radarcharts", 28, H - 62);

  const caption = (post.caption || "").replace(/\s+/g, " ").trim();
  if (caption) {
    ctx.fillStyle = "rgba(255,247,231,0.86)";
    ctx.font = "500 18px system-ui, sans-serif";
    ctx.fillText(truncate(ctx, caption, W - 56), 28, H - 30);
  }
}

function truncate(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let lo = 0;
  let hi = text.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (ctx.measureText(text.slice(0, mid) + "…").width <= maxWidth) lo = mid;
    else hi = mid - 1;
  }
  return text.slice(0, lo).trimEnd() + "…";
}
