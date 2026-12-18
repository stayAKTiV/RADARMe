import assert from "node:assert/strict";

import { clearInstagramCache, getInstagramFeed, instagramConfigured } from "./instagramFeed.server";

/**
 * Contract: the Instagram feed route must never expose a token, must fall back
 * cleanly when no token is configured, and must map Graph API media to posts.
 */
async function run() {
  const saved = {
    token: process.env.INSTAGRAM_ACCESS_TOKEN,
    user: process.env.INSTAGRAM_USER_ID,
    version: process.env.INSTAGRAM_GRAPH_VERSION,
  };
  const realFetch = globalThis.fetch;

  try {
    // 1. No token → fallback, not configured.
    delete process.env.INSTAGRAM_ACCESS_TOKEN;
    clearInstagramCache();
    assert.equal(instagramConfigured(), false);
    const off = await getInstagramFeed();
    assert.equal(off.configured, false);
    assert.equal(off.source, "fallback");
    assert.deepEqual(off.posts, []);

    // 2. Token configured → calls graph.instagram.com and maps media.
    process.env.INSTAGRAM_ACCESS_TOKEN = "test-token-not-real";
    process.env.INSTAGRAM_USER_ID = "17841400000000000";
    process.env.INSTAGRAM_GRAPH_VERSION = "v21.0";
    clearInstagramCache();
    let calledUrl = "";
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      calledUrl = String(input);
      return new Response(
        JSON.stringify({
          data: [
            {
              id: "1",
              caption: "Lagos live",
              media_type: "VIDEO",
              media_url: "https://cdn.example/video.mp4",
              thumbnail_url: "https://cdn.example/thumb.jpg",
              permalink: "https://instagram.com/p/abc",
              timestamp: "2026-12-01T10:00:00+0000",
            },
            { id: "2", caption: "no image", media_type: "IMAGE" },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }) as typeof fetch;

    const live = await getInstagramFeed();
    assert.equal(live.configured, true);
    assert.equal(live.source, "instagram");
    assert.equal(live.posts.length, 1);
    assert.equal(live.posts[0].imageUrl, "https://cdn.example/thumb.jpg");
    assert.ok(calledUrl.startsWith("https://graph.instagram.com/v21.0/17841400000000000/media"));
    assert.ok(calledUrl.includes("access_token=test-token-not-real"));

    // 3. Upstream failure → fallback, error code only, no token in payload.
    clearInstagramCache();
    globalThis.fetch = (async () =>
      new Response("bad token test-token-not-real", { status: 400 })) as typeof fetch;
    const failed = await getInstagramFeed();
    assert.equal(failed.source, "fallback");
    assert.equal(failed.error, "instagram_http_400");
    assert.ok(!JSON.stringify(failed).includes("test-token-not-real"));

    // 4. Network throw → fallback.
    clearInstagramCache();
    globalThis.fetch = (async () => {
      throw new Error("offline");
    }) as typeof fetch;
    const down = await getInstagramFeed();
    assert.equal(down.source, "fallback");
    assert.equal(down.error, "instagram_unreachable");
  } finally {
    globalThis.fetch = realFetch;
    if (saved.token === undefined) delete process.env.INSTAGRAM_ACCESS_TOKEN;
    else process.env.INSTAGRAM_ACCESS_TOKEN = saved.token;
    if (saved.user === undefined) delete process.env.INSTAGRAM_USER_ID;
    else process.env.INSTAGRAM_USER_ID = saved.user;
    if (saved.version === undefined) delete process.env.INSTAGRAM_GRAPH_VERSION;
    else process.env.INSTAGRAM_GRAPH_VERSION = saved.version;
    clearInstagramCache();
  }
}

await run();
console.log("instagramFeed contract: ok");
