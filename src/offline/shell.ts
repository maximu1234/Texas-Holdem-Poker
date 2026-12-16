/** Static shell cache. Academy records stay in localStorage and are not listed here. */
export const SHELL_CACHE = "academy-shell";

/**
 * Service worker source for the built files only.
 * It never reads or writes localStorage, IndexedDB, or a network profile.
 */
export function shellScript(assets: readonly string[]): string {
  const list = JSON.stringify(assets);
  return `const CACHE = ${JSON.stringify(SHELL_CACHE)};
const ASSETS = ${list};
self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(ASSETS)).then(() => self.skipWaiting()),
  );
});
self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter((name) => name !== CACHE).map((name) => caches.delete(name)));
    const cache = await caches.open(CACHE);
    const keys = await cache.keys();
    await Promise.all(keys.map(async (request) => {
      const path = new URL(request.url).pathname;
      const keep = ASSETS.some((asset) => path.endsWith(String(asset).slice(2)));
      if (!keep) await cache.delete(request);
    }));
    await self.clients.claim();
  })());
});
self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;
  event.respondWith((async () => {
    const cached = await caches.match(event.request);
    if (cached) return cached;
    try {
      return await fetch(event.request);
    } catch (error) {
      if (event.request.mode === "navigate") {
        const index = await caches.match("./index.html");
        if (index) return index;
      }
      return Response.error();
    }
  })());
});
`;
}
