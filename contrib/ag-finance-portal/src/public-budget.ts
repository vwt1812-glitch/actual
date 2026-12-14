import type { Config } from './domain.ts';
import { validateBudgetYear } from './ledger.ts';
import { publicBudget } from './reporting.ts';
import type { Store } from './store.ts';

// Small, process-local cache. Both local writes and commits from another SQLite
// connection invalidate it. No user-controlled string becomes an unbounded key.
export function publicBudgetCache(
  store: Store,
  config: Config,
  now: () => number = Date.now,
) {
  type Entry = {
    revision: string;
    expires: number;
    value: ReturnType<typeof publicBudget>;
  };
  const entries = new Map<number, Entry>();
  const changes = store.db.prepare('SELECT total_changes() AS n');
  const version = store.db.prepare('PRAGMA data_version');
  return function budget(year: number) {
    validateBudgetYear(year);
    if (!config.publicSummary) throw new Error('Nur nach Freigabe verfügbar');
    const revision = `${String(changes.get()?.n)}:${String(version.get()?.data_version)}`;
    const cached = entries.get(year);
    if (cached && cached.revision === revision && cached.expires > now()) {
      return cached.value;
    }
    const value = publicBudget(store, config, year);
    entries.delete(year);
    if (entries.size >= 8) entries.delete(entries.keys().next().value!);
    entries.set(year, { revision, expires: now() + 60000, value });
    return value;
  };
}
