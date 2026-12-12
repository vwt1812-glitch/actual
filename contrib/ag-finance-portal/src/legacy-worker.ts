// Replaces Actual's previous root-scoped offline worker. No CacheStorage,
// IndexedDB or localStorage is deleted: previous local budgets stay intact.
export const legacyWorkerPaths = ['/sw.js', '/service-worker.js'];
export const retiredWorkerScript = `
self.addEventListener('install', event => event.waitUntil(self.skipWaiting()));
self.addEventListener('activate', event => event.waitUntil((async () => {
  await self.registration.unregister();
  const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  await Promise.all(windows.filter(client => new URL(client.url).origin === self.location.origin)
    .map(client => client.navigate('/?portal-updated=1').catch(() => undefined)));
})()));
`;
