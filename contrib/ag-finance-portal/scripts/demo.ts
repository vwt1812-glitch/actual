// Explicit opt-in; creates only isolated synthetic local data.
import { existsSync, readFileSync } from 'node:fs';

import type { Config } from '../src/domain.ts';
import { createStore } from '../src/store.ts';
if (!process.env.PORTAL_DEMO_DB) {
  throw new Error('PORTAL_DEMO_DB muss auf eine neue Testdatenbank zeigen');
}
if (existsSync(process.env.PORTAL_DEMO_DB)) {
  throw new Error('Testdatenbank existiert bereits');
}
const config = JSON.parse(
  readFileSync('config.example.json', 'utf8'),
) as Config;
const store = createStore(process.env.PORTAL_DEMO_DB, config);
for (let i = 0; i < 5; i++) {
  store.addUser(
    `Demo ${i + 1}`,
    i === 0 ? 'admin' : 'member',
    config.funds[Math.min(i, 3)].key,
    `demo-only-password-${i + 1}`,
  );
}
store.importTransactions('demo', [
  {
    id: 'sim-office',
    date: '2026-12-01',
    amountCents: -8490,
    payee: 'Bürobedarf Beispiel',
    notes: 'Rechnung SIM-2026-12',
  },
  {
    id: 'sim-software',
    date: '2026-12-01',
    amountCents: -2990,
    payee: 'Software Beispiel',
    notes: 'SIM-LIZ-01',
  },
  {
    id: 'sim-grant',
    date: '2026-12-01',
    amountCents: 536800,
    payee: 'Demo-Zuschuss',
    notes: 'Simulierte Monatsmittel',
  },
]);
store.status('bank', {
  state: 'demo',
  message: 'Simulierte Daten · keine Bankverbindung',
});
store.db.close();
console.log('Fünf Demo-Konten und simulierte Umsätze angelegt.');
