// Simple Street app helper. It lets phones install the site as an app and
// shows the last saved copy of the page if the internet drops.
// It always asks the network first, so updates show up right away.
// It never touches logins, trades or the news server (/api), or other sites.
const CACHE = "ss-app-v3";
const SHELL = ["./", "index.html", "manifest.webmanifest", "assets/app/favicon-32.png", "assets/app/icon-192.png"];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).catch(() => {}));
  self.skipWaiting();
});

self.addEventListener("activate", e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/data/")) return;
  // Ask the server if the page changed instead of using the browser's 10-minute copy,
  // so a site update shows on the next normal refresh.
  const fresh = req.mode === "navigate" || /\.(html|css|js)$/.test(url.pathname) ? fetch(req.url, { cache: "no-cache", credentials: "same-origin" }) : fetch(req);
  e.respondWith(
    fresh.then(res => {
      // A page that moved (like /schools to /schools/) must be sent as a redirect, or the browser refuses it.
      if (res.redirected && req.mode === "navigate") return Response.redirect(res.url, 302);
      if (res.ok && res.type === "basic") {
        const copy = res.clone();
        caches.open(CACHE).then(c => c.put(req, copy)).catch(() => {});
      }
      return res;
    }).catch(() => caches.match(req, { ignoreSearch: req.mode === "navigate" })
      .then(hit => hit || (req.mode === "navigate" ? caches.match("index.html") : undefined))
      .then(hit => hit || Response.error()))
  );
});
