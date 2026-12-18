import { createFileRoute } from "@tanstack/react-router";
import type {} from "@tanstack/react-start";

import { getInstagramFeed } from "@/lib/instagramFeed.server";

/**
 * GET /api/instagram
 *
 * Returns the live Instagram feed for the passage social panel. The access
 * token lives only in the server environment (`INSTAGRAM_ACCESS_TOKEN`); this
 * endpoint never exposes it. Without a token it answers 200 with
 * `{ configured: false, source: "fallback", posts: [] }` so the panel keeps
 * its static fallback.
 */
export const Route = createFileRoute("/api/instagram")({
  server: {
    handlers: {
      GET: async () => {
        const feed = await getInstagramFeed();
        return new Response(JSON.stringify(feed), {
          headers: {
            "Content-Type": "application/json",
            "Cache-Control": "public, max-age=300",
          },
        });
      },
    },
  },
});
