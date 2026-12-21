const VERSION = 'lootopia-shell-v6';
const CORE = [
  './',
  './index.html',
  './assets/ual-armed.glb',
  './audio/click_001.wav',
  './audio/confirmation_001.wav',
  './audio/back_001.wav',
  './audio/footstep_grass_000.ogg',
  './audio/impact_metal_medium_000.ogg',
  './audio/impact_wood_heavy_000.ogg',
  './audio/music/lobby.m4a',
];
self.addEventListener('install', (event) =>
  event.waitUntil(
    caches
      .open(VERSION)
      .then((cache) => cache.addAll(CORE))
      .then(() => self.skipWaiting()),
  ),
);
self.addEventListener('activate', (event) =>
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((key) => key !== VERSION).map((key) => caches.delete(key))),
      )
      .then(() => self.clients.claim()),
  ),
);
self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;
  event.respondWith(
    caches.match(request).then(
      (cached) =>
        cached ||
        fetch(request)
          .then((response) => {
            if (response.ok) {
              const copy = response.clone();
              caches.open(VERSION).then((cache) => cache.put(request, copy));
            }
            return response;
          })
          .catch(() => {
            if (request.mode === 'navigate') return caches.match('./index.html');
            throw new Error('Offline asset not cached');
          }),
    ),
  );
});
