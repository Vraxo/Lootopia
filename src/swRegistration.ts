/**
 * Service-worker registration: skipped entirely in local dev (it would
 * cache unhashed Vite modules and fight HMR), with self-healing
 * cleanup when an older dev worker is still controlling the tab.
 */
export function registerServiceWorkers() {
  // No service worker in local dev: it would cache unhashed dev modules
  // and fight Vite's HMR. Production (and any non-localhost host) gets
  // the offline worker.
  const isLocalDev = ['localhost', '127.0.0.1', '::1'].includes(location.hostname);
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    if (isLocalDev) {
      // Remove any worker an earlier dev run installed (one shipped a
      // buggy stale-while-revalidate branch that rejects fetches with
      // "network is not a function"). Unregistering alone does not free
      // the current tab -- it stays controlled until reload -- so clear
      // caches and reload once if this tab is controlled right now.
      void (async () => {
        try {
          const registrations = await navigator.serviceWorker.getRegistrations();
          if (!registrations.length) return;
          await Promise.all(registrations.map((r) => r.unregister()));
          const keys = await caches.keys();
          await Promise.all(keys.map((key) => caches.delete(key)));
          if (navigator.serviceWorker.controller) {
            try {
              if (sessionStorage.getItem('lootopia-dev-sw-cleaned')) return;
              sessionStorage.setItem('lootopia-dev-sw-cleaned', '1');
            } catch {
              // Storage unavailable: fall through and reload anyway.
            }
            location.reload();
          }
        } catch {
          // Cleanup is best-effort; dev continues without a worker.
        }
      })();
    } else {
      const hadController = !!navigator.serviceWorker.controller;
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        // An updated worker took control mid-session (e.g. v10 replacing
        // a buggy v9): reload once so this tab runs under the new worker
        // instead of limping on the old one's broken fetch handling.
        if (!hadController) return;
        try {
          if (sessionStorage.getItem('lootopia-sw-update-reload')) return;
          sessionStorage.setItem('lootopia-sw-update-reload', '1');
        } catch {
          // Storage unavailable: fall through and reload anyway.
        }
        location.reload();
      });
      window.addEventListener('load', () =>
        navigator.serviceWorker
          .register(`${import.meta.env.BASE_URL}sw.js?v=10`)
          .then((registration) => registration.update())
          .catch((error) =>
            console.info('Offline cache is unavailable in this browser session.', error),
          ),
      );
    }
  }
}
