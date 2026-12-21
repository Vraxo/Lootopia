const VERSION = 'lootopia-shell-v11';
const CORE = [
  './index.html',
  './assets/ual-armed.glb',
  './audio/click_001.wav',
  './audio/confirmation_001.wav',
  './audio/back_001.wav',
  './audio/impact_metal_medium_000.ogg',
  './audio/impact_wood_heavy_000.ogg',
  './audio/music/lobby.m4a',
  './audio/dance-moves.mp3',
];
self.addEventListener('install', (event) =>
  event.waitUntil(
    (async () => {
      const cache = await caches.open(VERSION);
      // Cache per item: one unreachable asset must never block the new
      // worker from activating (all-or-nothing addAll can strand users
      // on the previous worker indefinitely).
      await Promise.all(CORE.map((url) => cache.add(url).catch(() => undefined)));
      await self.skipWaiting();
    })(),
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
  // Dev-server module graphs (Vite dev / proxied previews) must never
  // be intercepted: stale-while-revalidate on unhashed modules serves
  // outdated game code indefinitely. Production bundles are hashed
  // assets and unaffected.
  const pathname = new URL(request.url).pathname;
  if (/^\/(src|node_modules)\//.test(pathname) || pathname.includes('/.vite/')) return;
  // Let media range requests stream straight from the network; partial
  // responses must not go through the Cache API.
  if (request.headers.has('range')) return;

  const url = new URL(request.url);
  const isNavigation = request.mode === 'navigate';
  // Vite content-hashed bundles/fonts are immutable per filename, so
  // they are safe to serve cache-first forever.
  const isHashedAsset = /-[A-Za-z0-9_-]{8,}\.[^/]+$/.test(url.pathname);

  event.respondWith(
    (async () => {
      const cache = await caches.open(VERSION);

      if (isNavigation) {
        // Network-first for HTML: a cached page from a previous deploy
        // references hashed JS bundles that no longer exist on the
        // server, which breaks the load entirely. Fall back to the
        // cached shell only when offline.
        try {
          const response = await fetch(request);
          if (response.ok) cache.put('./index.html', response.clone());
          return response;
        } catch {
          const cached = await caches.match('./index.html');
          if (cached) return cached;
          throw new Error('Offline and no cached shell available');
        }
      }

      if (isHashedAsset) {
        const cached = await cache.match(request);
        if (cached) return cached;
        const response = await fetch(request);
        if (response.ok) cache.put(request, response.clone());
        return response;
      }

      // Unhashed assets (model, audio): stale-while-revalidate so
      // updates land on the next load without blocking this one.
      const cached = await cache.match(request);
      const networkPromise = fetch(request)
        .then((response) => {
          if (response.ok && response.status === 200)
            cache.put(request, response.clone());
          return response;
        })
        .catch(() => null);
      if (cached) {
        // The fetch is already in flight; keep the worker alive until
        // it lands so the cache refresh completes, then serve stale.
        event.waitUntil(networkPromise);
        return cached;
      }
      const response = await networkPromise;
      if (response) return response;
      return new Response('Offline asset not cached', { status: 504 });
    })(),
  );
});
