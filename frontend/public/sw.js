/* Service worker: makes the site installable and readable offline.
   - app shell + hashed assets: cached for instant start
   - recipes/categories: network first, last copy when offline
   - photos and fonts: cached as you browse
   - everything else under /api (login, shopping list, writes) always goes to the network */
const VERSION = 'v1';
const SHELL = `shell-${VERSION}`;
const DATA = `data-${VERSION}`;
const MEDIA = `media-${VERSION}`;
const KEEP = [SHELL, DATA, MEDIA];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(SHELL).then((c) => c.addAll(['/', '/manifest.webmanifest', '/icon-192.png'])));
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => !KEEP.includes(k)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

async function networkFirst(request, cacheName, fallbackKey) {
  try {
    const response = await fetch(request);
    if (response.ok) (await caches.open(cacheName)).put(fallbackKey || request, response.clone());
    return response;
  } catch (err) {
    const cached = await caches.match(fallbackKey || request);
    if (cached) return cached;
    throw err;
  }
}

async function cacheFirst(request, cacheName) {
  const cached = await caches.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok) (await caches.open(cacheName)).put(request, response.clone());
  return response;
}

async function staleWhileRevalidate(request, cacheName, limit) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);
  const refresh = fetch(request)
    .then(async (response) => {
      if (response.ok || response.type === 'opaque') {
        await cache.put(request, response.clone());
        if (limit) {
          const keys = await cache.keys();
          if (keys.length > limit) await cache.delete(keys[0]);
        }
      }
      return response;
    })
    .catch(() => cached);
  return cached || refresh;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  const sameOrigin = url.origin === self.location.origin;

  if (sameOrigin && url.pathname.startsWith('/api/')) {
    const readable = url.pathname === '/api/categories' || url.pathname.startsWith('/api/recipes');
    if (readable) event.respondWith(networkFirst(request, DATA));
    return; // everything else: plain network (never cached)
  }
  if (request.mode === 'navigate') {
    event.respondWith(networkFirst(request, SHELL, '/')); // one SPA shell serves every route
    return;
  }
  if (sameOrigin && url.pathname.startsWith('/assets/')) {
    event.respondWith(cacheFirst(request, SHELL)); // content-hashed: safe to keep forever
    return;
  }
  if (['image', 'font', 'style'].includes(request.destination)) {
    event.respondWith(staleWhileRevalidate(request, MEDIA, 120));
    return;
  }
  if (sameOrigin) event.respondWith(staleWhileRevalidate(request, SHELL));
});
