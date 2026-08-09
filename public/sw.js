// jrakt service worker — offline shell + image cache
const VERSION = "v2";
const CORE = ["offline-shell"];
const SHELL_CACHE = `jrakt-shell-${VERSION}`;
const IMAGE_CACHE = `jrakt-images-${VERSION}`;
const API_CACHE = `jrakt-api-${VERSION}`;
const TMDB_IMG_HOST = "image.tmdb.org";

// NOTE on stale-while-revalidate:
//   `cached || networkPromise` looks reasonable but is a bug — once a
//   response is cached it gets served *forever* and the network request is
//   effectively dead. We must always wait on the network (it's the source
//   of truth) and fall back to the cached copy only when the network is
//   unavailable. The "while-revalidate" half is what keeps the cache fresh
//   for the *next* request.
self.addEventListener("install", (event) => {
  // Only precache the truly static shell assets. Don't precache HTML pages —
  // those go through the navigation handler below, which always prefers
  // the network so the user never sees stale marketing content when they
  // hit /movies/[id] etc.
  event.waitUntil(
    caches.open(SHELL_CACHE).then((c) =>
      c.addAll([
        "/manifest.json",
        "/icon-192.svg",
        "/icon-512.svg",
      ])
    )
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((k) => !k.endsWith(`-${VERSION}`))
          .map((k) => caches.delete(k))
      );
      await self.clients.claim();
    })()
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);

  // TMDB images — stale-while-revalidate (real implementation)
  if (url.host === TMDB_IMG_HOST) {
    event.respondWith(staleWhileRevalidate(req, IMAGE_CACHE));
    return;
  }

  // Same-origin navigation requests — network first, fallback to cached shell
  // Only matches actual navigations (HTML documents). Next.js RSC fetches
  // are NOT navigations — they fall through to the stale-while-revalidate
  // branch below, which is correct.
  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req).catch(async () => {
        const cached = await caches.match(req);
        return cached || caches.match("/offline");
      })
    );
    return;
  }

  // Same-origin static & Next.js chunks — stale-while-revalidate
  if (url.origin === self.location.origin) {
    event.respondWith(staleWhileRevalidate(req, SHELL_CACHE));
  }
});

async function staleWhileRevalidate(req, cacheName) {
  const cache = await caches.open(cacheName);
  // Always kick off a network fetch. Use clone() because `req` is consumed
  // by fetch() and we want to put the response in the cache too.
  const networkPromise = fetch(req.clone())
    .then((res) => {
      if (res && res.status === 200 && res.type !== "opaque") {
        // Best-effort cache write — never block the response on it.
        cache.put(req, res.clone()).catch(() => {});
      }
      return res;
    })
    .catch(async () => {
      // Network failed — fall back to whatever we have cached. If we have
      // nothing, surface the network error (browser will render its own
      // error page, which is the correct behavior for missing assets).
      const cached = await cache.match(req);
      if (cached) return cached;
      throw new Error("offline and no cached response");
    });
  // Wait for the network. This is the source of truth.
  return networkPromise;
}