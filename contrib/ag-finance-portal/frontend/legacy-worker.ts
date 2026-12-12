import { legacyWorkerPaths } from '../src/legacy-worker.ts';

export async function retireLegacyWorkers() {
  if (!('serviceWorker' in navigator)) return false;
  try {
    const registrations = await navigator.serviceWorker.getRegistrations();
    let removed = false;
    for (const registration of registrations) {
      const worker =
        registration.active || registration.waiting || registration.installing;
      if (!worker) continue;
      const url = new URL(worker.scriptURL);
      if (
        url.origin === window.location.origin &&
        legacyWorkerPaths.includes(url.pathname) &&
        registration.scope === `${window.location.origin}/`
      ) {
        removed = (await registration.unregister()) || removed;
      }
    }
    if (removed) {
      window.location.replace('/?portal-updated=1');
      return true;
    }
  } catch {
    /* The portal remains usable when the browser denies worker access. */
  }
  return false;
}
