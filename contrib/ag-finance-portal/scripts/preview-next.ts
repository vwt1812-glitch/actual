import { mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { mergeCostGuide } from '../src/config.ts';
import type { Config, Transaction } from '../src/domain.ts';
import { portalServer } from '../src/server.ts';
import { createStore } from '../src/store.ts';

// Separate synthetic review service. Never opens the user's test database.
mkdirSync('test-results', { recursive: true });
const directory = mkdtempSync(resolve('test-results/preview-next-'));
const config = mergeCostGuide({
  ...JSON.parse(readFileSync('config.example.json', 'utf8')),
  testMode: true,
}) as Config;
const store = createStore(join(directory, 'preview.sqlite'), config);
for (let index = 0; index < 5; index++) {
  store.addUser(
    `Demo ${index + 1}`,
    index === 0 ? 'admin' : 'member',
    config.funds[Math.min(index, 3)].key,
    `demo-only-password-${index + 1}`,
  );
}
const admin = store.users().find(user => user.role === 'admin')!;
const grant: Transaction = {
  id: 'preview-grant',
  date: '2026-11-15',
  amountCents: 3757600,
  payee: 'Stadt Beispiel',
};
store.importTransactions('preview', [
  grant,
  {
    id: 'preview-fee',
    date: '2026-12-01',
    amountCents: -1190,
    notes: 'Entgeltabschluss Sparkasse',
  },
  {
    id: 'preview-combined',
    date: '2026-12-01',
    amountCents: -30000,
    payee: 'Beispiel Handel',
    notes: 'Zwei Rechnungen',
  },
]);
store.setFinancialRule(admin, grant.id, grant, store.financing().version, {
  period: 'city-2026-may-nov',
});
for (const [index, amount] of [10000, 20000].entries()) {
  const doc = store.upload(
    admin,
    `Beispielrechnung-${index + 1}.pdf`,
    Buffer.from(`%PDF-1.4 synthetic preview ${index}`),
  ).id;
  store.update(admin, [
    {
      id: doc,
      version: 1,
      fields: {
        amountCents: amount,
        date: '2026-12-01',
        payee: 'Beispiel Handel',
        invoice: `SIM-${index}`,
      },
      assignment: {
        responsible: admin.id,
        fund: 'groupA',
        kind: 'group',
        eligible: false,
        costTag: 'mw-buero-bedarf',
        budgetYear: 2026,
      },
    },
  ]);
}
const port = Number(process.env.PORTAL_PREVIEW_PORT || 5011);
const server = portalServer(store, config, {
  origin: `http://127.0.0.1:${port}`,
  secure: false,
  publicDir: resolve(
    process.env.PORTAL_BUILD_DIR || 'test-results/next-build',
    'public',
  ),
});
server.listen(port, '127.0.0.1', () =>
  console.log(
    `Synthetische Vorschau: http://127.0.0.1:${port} · Demo 1 · demo-only-password-1`,
  ),
);
process.on('SIGINT', () =>
  server.close(() => {
    store.db.close();
    process.exit(0);
  }),
);
