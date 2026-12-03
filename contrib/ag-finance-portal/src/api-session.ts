import { mkdir, readFile } from 'node:fs/promises';

import type * as ActualAPI from '@actual-app/api';

import type { Config } from './domain.ts';

let pending: Promise<unknown> = Promise.resolve();
// The API has one global budget context. File booking and scheduled bank reads
// must never open different contexts concurrently within this portal process.
export function withActual<T>(
  config: Config,
  operation: (api: typeof ActualAPI) => Promise<T>,
): Promise<T> {
  const run = pending.then(async () => {
    const settings = config.actual;
    if (!settings) {
      throw new Error('Actual-Anbindung ist noch nicht eingerichtet');
    }
    const api = await import('@actual-app/api');
    try {
      const password = (await readFile(settings.passwordFile, 'utf8')).replace(
        /\r?\n$/,
        '',
      );
      const dataDir = process.env.ACTUAL_CACHE || 'data/actual-cache';
      await mkdir(dataDir, { recursive: true, mode: 0o700 });
      await api.init({ dataDir, serverURL: settings.serverURL, password });
      await api.downloadBudget(settings.budgetId);
      await api.sync();
      return await operation(api);
    } finally {
      await api.shutdown().catch(() => undefined);
    }
  });
  pending = run.catch(() => undefined);
  return run;
}
