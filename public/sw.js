/* Keeps the last view of the app readable without a connection. Everything here is wiped on sign-out. */
const CODE = "proof-code-1", PAGES = "proof-pages-1", DATA = "proof-data-1", PHOTOS = "proof-photos-1";
const MAX_PHOTOS = 400;
const TABS = ["/workshop", "/feed", "/people"];

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil((async () => {
  const keep = [CODE, PAGES, DATA, PHOTOS];
  for (const k of await caches.keys()) if (!keep.includes(k)) await caches.delete(k);
  await self.clients.claim();
})()));

async function put(name, key, res) { try { await (await caches.open(name)).put(key, res); } catch { /* storage full */ } }

async function first(name, req, max) {
  const cache = await caches.open(name);
  const hit = await cache.match(req, { ignoreVary: true });
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok && res.status === 200) {
    await put(name, req, res.clone());
    if (max) { const keys = await cache.keys(); for (const k of keys.slice(0, Math.max(0, keys.length - max))) await cache.delete(k); }
  }
  return res;
}

self.addEventListener("fetch", (e) => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== location.origin) return;

  if (url.pathname.startsWith("/_next/static/")) return e.respondWith(first(CODE, req, 200));
  if (url.pathname.startsWith("/api/photos/") && url.searchParams.get("size") === "thumb") return e.respondWith(first(PHOTOS, req, MAX_PHOTOS));

  if (url.pathname === "/api/state") {
    return e.respondWith((async () => {
      try {
        const res = await fetch(req);
        if (res.ok) e.waitUntil(put(DATA, "/api/state", res.clone()));
        return res;
      } catch (err) {
        const saved = await caches.match("/api/state", { ignoreVary: true });
        if (!saved) throw err;
        const headers = new Headers(saved.headers);
        headers.set("x-proof-saved", "1");
        return new Response(saved.body, { status: 200, headers });
      }
    })());
  }

  if (req.mode === "navigate" && (url.pathname === "/" || TABS.includes(url.pathname) || url.pathname.startsWith("/join/"))) {
    e.respondWith((async () => {
      try {
        const res = await fetch(req);
        if (res.ok && !res.redirected && TABS.includes(url.pathname)) e.waitUntil(put(PAGES, url.pathname, res.clone()));
        return res;
      } catch (err) {
        // Any tab will do: they share one shell. An invite link opens the feed.
        const cache = await caches.open(PAGES);
        const want = TABS.includes(url.pathname) ? url.pathname : "/feed";
        for (const p of [want, ...TABS]) { const hit = await cache.match(p, { ignoreVary: true }); if (hit) return hit; }
        throw err;
      }
    })());
  }
});
