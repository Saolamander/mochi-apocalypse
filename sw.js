// PWA cache for Ver.0.1. Relative paths keep this working under a
// GitHub Pages subpath (e.g. https://user.github.io/repo/).
// Bump CACHE_VERSION whenever shipped files change; saves live in
// localStorage and are independent of this cache.
const CACHE_VERSION = 'mochi-apocalypse-v0.1.0';
const ASSETS = [
  './',
  './index.html',
  './style.css',
  './manifest.webmanifest',
  './src/config.js',
  './src/logic.js',
  './src/main.js',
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
  event.respondWith(
    caches.match(event.request, { ignoreSearch: true }).then((cached) => {
      if (cached) return cached;
      return fetch(event.request).then((response) => {
        const copy = response.clone();
        caches.open(CACHE_VERSION).then((cache) => cache.put(event.request, copy));
        return response;
      }).catch(() => {
        if (event.request.mode === 'navigate') return caches.match('./index.html');
        throw new Error('offline and not cached');
      });
    })
  );
});
