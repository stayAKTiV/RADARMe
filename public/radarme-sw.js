/**
 * RADARMe service worker
 * ======================
 *
 * Strategy
 * --------
 *  - Precache the app shell (document, manifest, icons, background) on install.
 *  - Hashed build assets under /assets/ are immutable, so they are cached
 *    cache-first and never revalidated.
 *  - Navigations are network-first with a cached-shell fallback, so any route
 *    opens offline instead of showing the browser's error page.
 *  - Everything else same-origin is stale-while-revalidate.
 *
 * Bump CACHE_VERSION on any change to this file's caching rules; `activate`
 * deletes every older `radarme-*` cache.
 */

const CACHE_VERSION = "v8";
const CACHE_NAME = `radarme-app-${CACHE_VERSION}`;

// The shell. Every entry must exist, or install fails as a whole — so this list
// stays deliberately small and points only at files the build always emits.
const SHELL_ASSETS = [
  "/",
  "/manifest.webmanifest",
  "/favicon.ico",
  "/media/brand/app-icon-192.png",
  "/media/brand/app-icon-512.png",
  "/media/brand/app-icon-maskable-512.png",
  "/media/brand/apple-touch-icon.png",
  "/backgrounds/main-bg.webp",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      // addAll is atomic; add individually so one missing file cannot abort the
      // whole install and leave the app with no service worker at all.
      .then((cache) =>
        Promise.all(
          SHELL_ASSETS.map((url) =>
            cache.add(new Request(url, { cache: "reload" })).catch(() => undefined),
          ),
        ),
      )
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith("radarme-") && key !== CACHE_NAME)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

/** Immutable, content-hashed build output. */
function isImmutableAsset(url) {
  return url.pathname.startsWith("/assets/");
}

/** Same-origin media and fonts: cacheable, but not hashed. */
function isCacheableStatic(url) {
  return (
    url.pathname.startsWith("/media/") ||
    url.pathname.startsWith("/icons/") ||
    url.pathname.startsWith("/backgrounds/") ||
    url.pathname.startsWith("/fonts/")
  );
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Never cache API traffic or auth — those must always hit the network.
  if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/auth/")) return;

  // Navigations: network-first, fall back to the cached shell so a deep link
  // still opens offline.
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.ok) {
            const copy = response.clone();
            void caches.open(CACHE_NAME).then((cache) => cache.put("/", copy));
          }
          return response;
        })
        .catch(async () => {
          const cache = await caches.open(CACHE_NAME);
          return (
            (await cache.match("/")) ||
            (await cache.match("/manifest.webmanifest")) ||
            Response.error()
          );
        }),
    );
    return;
  }

  // Hashed assets: cache-first, they can never change under the same URL.
  if (isImmutableAsset(url)) {
    event.respondWith(
      caches.open(CACHE_NAME).then(async (cache) => {
        const cached = await cache.match(request);
        if (cached) return cached;
        const response = await fetch(request);
        if (response && response.ok) void cache.put(request, response.clone());
        return response;
      }),
    );
    return;
  }

  // Media, fonts, icons: stale-while-revalidate.
  if (isCacheableStatic(url)) {
    event.respondWith(
      caches.open(CACHE_NAME).then(async (cache) => {
        const cached = await cache.match(request);
        const network = fetch(request)
          .then((response) => {
            if (response && response.ok) void cache.put(request, response.clone());
            return response;
          })
          .catch(() => undefined);
        return cached || (await network) || Response.error();
      }),
    );
  }
});
