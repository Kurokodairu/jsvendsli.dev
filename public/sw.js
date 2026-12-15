// jsvendsli.dev used to be the crypto desk, which installed a service worker here.
// This replacement clears its caches, unregisters itself and reloads open tabs,
// so old visitors see the current site. The desk now lives at crypto.jsvendsli.dev.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) await caches.delete(key);
    await self.registration.unregister();
    for (const client of await self.clients.matchAll({ type: 'window' })) client.navigate(client.url);
  })());
});
