// PWA cache for Ver.0.1. Relative paths keep this working under a
// GitHub Pages subpath (e.g. https://user.github.io/repo/).
// Bump CACHE_VERSION whenever shipped files change; saves live in
// localStorage and are independent of this cache.
const CACHE_VERSION = 'mochi-apocalypse-v0.1.2';
const ASSETS = [
  './',
  './index.html',
  './style.css?v=0.1.2',
  './manifest.webmanifest',
  './src/config.js',
  './src/logic.js',
  './src/main.js?v=0.1.2',
  './src/data/characters.js',
  './src/data/buildings.js',
  './assets/icons/icon-192.png',
  './assets/icons/icon-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_VERSION)
      .then((cache) => cache.addAll(ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  // Code and pages are network-first so fixes reach phones promptly;
  // the cache is the offline fallback. Icons stay cache-first.
  const networkFirst = event.request.mode === 'navigate'
    || /\.(?:html|js|css|webmanifest)$/.test(url.pathname);
  if (networkFirst) {
    event.respondWith(
      fetch(event.request).then((response) => {
        const copy = response.clone();
        caches.open(CACHE_VERSION).then((cache) => cache.put(event.request, copy));
        return response;
      }).catch(() => caches.match(event.request, { ignoreSearch: true })
        .then((cached) => cached || caches.match('./index.html')))
    );
    return;
  }
  event.respondWith(
    caches.match(event.request, { ignoreSearch: true }).then((cached) => {
      if (cached) return cached;
      return fetch(event.request).then((response) => {
        const copy = response.clone();
        caches.open(CACHE_VERSION).then((cache) => cache.put(event.request, copy));
        return response;
      });
    })
  );
});
