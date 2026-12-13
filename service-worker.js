const CACHE_NAME = "ju-live-v10";
const APP_FILES = [
  "./",
  "./index.html",
  "./inbox.html",
  "./js/inbox.js",
  "./js/notifications.js",
  "./js/calls.js",
  "./manifest.json"
];

self.addEventListener("install", event => {
  event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.addAll(APP_FILES)));
  self.skipWaiting();
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys().then(names => Promise.all(
      names.filter(name => name.startsWith("ju-live-") && name !== CACHE_NAME).map(name => caches.delete(name))
    ))
  );
  self.clients.claim();
});

self.addEventListener("fetch", event => {
  if (event.request.method !== "GET") return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin && url.hostname !== "cdn.jsdelivr.net") return;

  // Always check the network first for page navigations so the main site
  // cannot remain stuck on an older cached homepage after a deployment.
  if (event.request.mode === "navigate") {
    event.respondWith((async () => {
      try {
        const response = await fetch(event.request, { cache: "no-store" });
        if (response.ok) {
          const cache = await caches.open(CACHE_NAME);
          cache.put("./index.html", response.clone()).catch(() => {});
        }
        return response;
      } catch (error) {
        return (await caches.match(event.request)) ||
          (await caches.match("./index.html")) ||
          Response.error();
      }
    })());
    return;
  }

  // Use network-first for the homepage itself, even when requested directly.
  const isHomepage = url.origin === self.location.origin &&
    (url.pathname.endsWith("/index.html") || url.pathname.endsWith("/JU_LIVE/") || url.pathname.endsWith("/JU_LIVE"));
  if (isHomepage) {
    event.respondWith((async () => {
      try {
        const response = await fetch(event.request, { cache: "no-store" });
        if (response.ok) {
          const cache = await caches.open(CACHE_NAME);
          cache.put(event.request, response.clone()).catch(() => {});
        }
        return response;
      } catch (error) {
        return (await caches.match(event.request)) || Response.error();
      }
    })());
    return;
  }

  event.respondWith((async () => {
    try {
      const response = await fetch(event.request);
      if (response.ok) {
        const cache = await caches.open(CACHE_NAME);
        cache.put(event.request, response.clone()).catch(() => {});
      }
      return response;
    } catch (error) {
      return (await caches.match(event.request)) || Response.error();
    }
  })());
});
