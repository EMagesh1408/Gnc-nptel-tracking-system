// Service worker: makes the app installable and resilient offline, without ever serving stale
// data. API calls (/api/) always go to the network; page loads try the network first (so a new
// deployment is picked up immediately) and fall back to the cached app shell only when offline.
// Hashed build assets are cache-first because their file names change on every release.
const CACHE = "nptel-app-v5";
const PRECACHE = ["/", "/index.html", "/logo.png", "/favicon.png", "/apple-touch-icon.png", "/manifest.webmanifest?v=4", "/icons/icon-192.png", "/icons/icon-512.png"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(PRECACHE)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  const { request } = e;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return; // fonts etc. go straight to the network
  if (url.pathname.startsWith("/api/")) return; // student data is never cached

  if (request.mode === "navigate") {
    e.respondWith(
      fetch(request)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put("/index.html", copy));
          return res;
        })
        .catch(() => caches.match("/index.html"))
    );
    return;
  }

  if (["script", "style", "image", "font", "worker"].includes(request.destination)) {
    e.respondWith(
      caches.match(request).then((hit) => {
        const refresh = fetch(request)
          .then((res) => {
            if (res.ok) {
              const copy = res.clone();
              caches.open(CACHE).then((c) => c.put(request, copy));
            }
            return res;
          })
          .catch(() => hit);
        return hit || refresh;
      })
    );
  }
});
