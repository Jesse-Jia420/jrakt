// jrakt service worker — offline shell + image cache
const VERSION = "v1";
const CORE = ["offline-shell"];
const SHELL_CACHE = `jrakt-shell-${VERSION}`;
const IMAGE_CACHE = `jrakt-images-${VERSION}`;
const API_CACHE = `jrakt-api-${VERSION}`;
const TMDB_IMG_HOST = "image.tmdb.org";

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE).then((c) =>
      c.addAll([
        "/",
        "/movies",
        "/shows",
        "/docs/api",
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

  // TMDB images — stale-while-revalidate
  if (url.host === TMDB_IMG_HOST) {
    event.respondWith(staleWhileRevalidate(req, IMAGE_CACHE));
    return;
  }

  // Same-origin navigation requests — network first, fallback to cached shell
  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req).catch(async () => {
        const cached = await caches.match(req);
        return cached || caches.match("/");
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
  const cached = await cache.match(req);
  const networkPromise = fetch(req)
    .then((res) => {
      if (res && res.status === 200 && res.type !== "opaque") {
        cache.put(req, res.clone()).catch(() => {});
      }
      return res;
    })
    .catch(() => cached);
  return cached || networkPromise;
}