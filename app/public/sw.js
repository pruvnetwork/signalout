// Network first, cache as fallback: always fresh with signal, still opens with none.
const C = "signalout-v3";
const FILES = ["app.html", "app.js", "app.css", "site.css", "manifest.json", "icon.svg", "fonts/inter.woff2", "fonts/space-grotesk.woff2", "fonts/jbm-400.woff2", "fonts/jbm-500.woff2"];
self.addEventListener("install", (e) => { e.waitUntil(caches.open(C).then((c) => c.addAll(FILES))); self.skipWaiting(); });
self.addEventListener("activate", (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== C).map((k) => caches.delete(k))))); self.clients.claim(); });
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin) return;
  e.respondWith(fetch(e.request).then((res) => {
    const copy = res.clone(); caches.open(C).then((c) => c.put(e.request, copy)); return res;
  }).catch(() => caches.match(e.request, { ignoreSearch: true }).then((r) => r || caches.match("app.html"))));
});
