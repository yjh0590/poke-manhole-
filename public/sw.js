import { entries, entriesForRegion } from './catalog.js';
import { dex } from './dex-data.js';

const scope = new URL(self.registration.scope);
const cachePrefix = 'poke-route:' + scope.pathname + ':';
const cacheName = cachePrefix + 'v19';
const scopedPath = path => new URL('.' + path, scope).pathname;
const files = [
  '/', '/styles.css', '/app.js', '/catalog.js', '/national-data.js', '/storage.js', '/dex-data.js', '/map.js', '/backup.js', '/card.js', '/trip.js', '/japan-map.js', '/boot.js', '/rotom-dex.png', '/boot-lens.webp', '/boot-eye-left.webp', '/boot-eye-right.webp', '/boot-mouth.webp', '/rotom-eyes.webp', '/galmuri11.woff2', '/galmuri11-bold.woff2', '/app.webmanifest',
  '/icon.png', '/icon-large.png',
  ...entriesForRegion('hokkaido').map(entry => entry.art),
].map(scopedPath);
const catalogImages = new Set([
  ...entries.map(entry => entry.art),
  ...Object.values(dex).flatMap(item => ['/dex-' + item.id + '.png', '/dex-' + item.id + '.webp']),
].map(scopedPath));

self.addEventListener('install', event => {
  event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(files)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys
    .filter(key => key !== cacheName && (key.startsWith(cachePrefix) || (scope.pathname === '/' && /^poke-route-v\d+$/.test(key))))
    .map(key => caches.delete(key)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', event => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (catalogImages.has(url.pathname)) {
    event.respondWith(caches.open(cacheName).then(async cache => {
      const saved = await cache.match(url.pathname);
      if (saved) return saved;
      const response = await fetch(request);
      if (response.ok) {
        try { await cache.put(url.pathname, response.clone()); } catch { /* Display the image even if storage is full. */ }
      }
      return response;
    }));
  } else if (files.includes(url.pathname)) {
    event.respondWith(fetch(request).catch(() => caches.open(cacheName).then(cache =>
      cache.match(url.pathname).then(response => response ?? Response.error()),
    )));
  }
});
