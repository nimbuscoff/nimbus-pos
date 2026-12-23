/* ==========================================================================
   NIMBUS POS — SERVICE WORKER (ONLINE + OFFLINE PWA ENGINE)
   Strategy:
   - App Shell (HTML / CSS / JS / SVG): Network-First with Offline Cache Fallback
     -> Online gets latest bugfixes immediately; Offline serves cached app smoothly!
   - External APIs (Google Apps Script, Gemini API, Drive): Network-Only (never cached)
   ========================================================================== */
const CACHE_NAME = "nimbus-pos-cache-v20261220-15";

const PRECACHE_ASSETS = [
  "./",
  "./index.html",
  "./scanner.html",
  "./invoice-upload.html",
  "./manifest.json",
  "./icon-nimbus.svg",
  "./css/style.css",
  "./css/receipt.css",
  "./js/data.js",
  "./js/nimbus-catalog-seed.js",
  "./js/icons.js",
  "./js/promptpay.js",
  "./js/store.js",
  "./js/google-sync.js",
  "./js/code-gs-bundle.js",
  "./js/staff.js",
  "./js/roster.js",
  "./js/invoice-scanner.js",
  "./js/accounting-ledger.js",
  "./js/editor.js",
  "./js/studio-bridge.js",
  "./js/app.js"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => Promise.allSettled(PRECACHE_ASSETS.map((url) => cache.add(url))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);

  // Never intercept Google Apps Script, Gemini API, or Drive endpoints
  if (
    url.hostname.includes("script.google.com") ||
    url.hostname.includes("script.googleusercontent.com") ||
    url.hostname.includes("generativelanguage.googleapis.com") ||
    url.hostname.includes("drive.google.com")
  ) {
    return;
  }

  // Same-origin app assets: Network-First -> Cache Fallback (ignoreSearch so ?v= matches!)
  if (url.origin === self.location.origin) {
    event.respondWith(
      fetch(req)
        .then((networkResp) => {
          if (networkResp && networkResp.status === 200) {
            const clone = networkResp.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, clone)).catch(() => {});
          }
          return networkResp;
        })
        .catch(() =>
          caches.match(req, { ignoreSearch: true }).then((cached) => {
            if (cached) return cached;
            if (req.mode === "navigate") {
              return caches.match("./index.html", { ignoreSearch: true });
            }
            return new Response("Offline", { status: 503, statusText: "Offline" });
          })
        )
    );
    return;
  }

  // Third-party static fonts/icons (Google Fonts / Lucide): Stale-While-Revalidate
  event.respondWith(
    caches.match(req).then((cached) => {
      const fetchPromise = fetch(req)
        .then((resp) => {
          if (resp && resp.status === 200) {
            const clone = resp.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, clone)).catch(() => {});
          }
          return resp;
        })
        .catch(() => cached);
      return cached || fetchPromise;
    })
  );
});
