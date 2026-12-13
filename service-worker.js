const CACHE_NAME = "ju-live-v7";
const APP_FILES = [
  "./",
  "./index.html",
  "./inbox.html",
  "./js/inbox.js",
  "./js/notifications.js",
  "./js/calls.js",
  "./js/calls.js",
  "./manifest.json"
];

self.addEventListener("install",(event) => {
  event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.addAll(APP_FILES)));
  self.skipWaiting();
});

self.addEventListener("activate",(event) => {
  event.waitUntil(
    caches.keys().then(names => Promise.all(
      names.filter(name => name.startsWith("ju-live-") && name !== CACHE_NAME).map(name => caches.delete(name))
    ))
  );
  self.clients.claim();
});

self.addEventListener("fetch",(event) => {
  if (event.request.method !== "GET") return;
  event.respondWith((async () => {
    const cached = await caches.match(event.request);
    if (cached) return cached;
    try {
      const response = await fetch(event.request);
      const url = new URL(event.request.url);
      if (response.ok && (url.origin === self.location.origin || url.hostname === "cdn.jsdelivr.net")) {
        const cache = await caches.open(CACHE_NAME);
        cache.put(event.request,response.clone()).catch(() => {});
      }
      return response;
    } catch (error) {
      if (event.request.mode === "navigate") {
        return (await caches.match("./index.html")) || Response.error();
      }
      return Response.error();
    }
  })());
});
