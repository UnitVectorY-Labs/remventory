// Minimal service worker to enable home-screen installation while keeping
// all API and page requests network-first without stale caching.
self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("fetch", (event) => {
  if (event.request.mode !== "navigate") return;
  event.respondWith(
    fetch(event.request).catch(() => new Response(
      '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Remventory — Offline</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px;background:#faf8f2;color:#2d3934;font-family:system-ui,-apple-system,sans-serif}main{max-width:420px;background:#fffefa;border:1px solid #e4e5d9;border-radius:12px;padding:24px;text-align:center}h1{margin:0 0 8px;font-family:Georgia,serif;font-weight:400;font-size:1.5rem}p{margin:0;color:#7b8177;line-height:1.5}</style></head><body><main><h1>Remventory is offline</h1><p>Check your connection to your Remventory server and try again.</p></main></body></html>',
      { status: 503, headers: { "Content-Type": "text/html; charset=utf-8" } }
    ))
  );
});
