const CORE = 'oma-journey-core-v04-frontier1';
const ART = 'oma-journey-art-v01';
const root = new URL(self.registration.scope);
const precache = [
  './', './index.html', './style.css', './manifest.webmanifest', './icon-192.png', './icon-512.png',
  './src/main.mjs', './src/ui.mjs', './src/save.mjs', './src/engine.mjs', './src/creatures.mjs',
  './src/battle.mjs', './src/capture.mjs', './src/evolution.mjs', './src/inventory.mjs',
  './src/frontier.mjs', './src/events.mjs', './src/environment.mjs', './src/travel.mjs', './src/journal.mjs', './src/anime.mjs',
  './src/director.mjs', './src/director-contract.mjs', './src/director-client.mjs',
  './src/data/catalog.mjs', './src/data/legacy-names.mjs', './src/data/region.mjs',
  ...['striaton', 'meadow', 'forest', 'pond', 'cave', 'nacrene'].map(name => './assets/scenery/' + name + '.webp'),
];
const shell = new URL('index.html', root).href;
const urls = new Set(precache.map(path => new URL(path, root).href));

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const legacyUpgrade = await caches.has('oma-journey-core-v02');
    const cache = await caches.open(CORE);
    await cache.addAll(precache.map(path => new Request(new URL(path, root), { cache: 'reload' })));
    // The v0.2 worker can serve the new HTML while leaving its modules uncached.
    // Take control after the complete v0.3 shell is cached. Later releases wait.
    if (legacyUpgrade) await self.skipWaiting();
  })());
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith('oma-journey-core-') && key !== CORE)
      .map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const request = event.request, url = new URL(request.url);
  if (request.method !== 'GET') return;
  if (url.origin === root.origin &&
      (urls.has(url.href) || (request.mode === 'navigate' && [root.pathname, new URL(shell).pathname].includes(url.pathname)))) {
    event.respondWith((async () => {
      const cache = await caches.open(CORE);
      const cached = await cache.match(request.mode === 'navigate' ? shell : url.href);
      return cached ?? fetch(request);
    })());
  } else if (url.hostname === 'raw.githubusercontent.com' && url.pathname.startsWith('/PokeAPI/sprites/')) {
    event.respondWith((async () => {
      const cache = await caches.open(ART);
      const cached = await cache.match(request);
      if (cached) return cached;
      const response = await fetch(request);
      if (response.ok || response.type === 'opaque') {
        try { await cache.put(request, response.clone()); } catch { /* Artwork still displays if storage is full. */ }
      }
      return response;
    })());
  }
});
