import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { chromium, expect } from '@playwright/test';

import type { Config } from '../src/domain.ts';
import { portalServer } from '../src/server.ts';
import { createStore } from '../src/store.ts';

const dir = mkdtempSync(join(tmpdir(), 'ag-pending-ui-'));
const config = JSON.parse(
  readFileSync('config.example.json', 'utf8'),
) as Config;
const store = createStore(join(dir, 'db.sqlite'), config);
store.addUser(
  'Admin',
  'admin',
  'agGeneral',
  'synthetic-browser-admin-password',
);
store.addUser(
  'Example member',
  'member',
  'groupB',
  'synthetic-browser-member-password',
);
const member = store.users().find(u => u.name === 'Example member')!;
store.importTransactions('synthetic', [
  {
    id: 'example',
    date: '2026-12-10',
    payee: 'Example recipient',
    notes: 'SYNTHETIC-PAYMENT',
    amountCents: -12345,
  },
]);
const origin = 'http://127.0.0.1:5016';
const server = portalServer(store, config, {
  origin,
  secure: false,
  publicDir: resolve('dist/public'),
});
server.listen(5016, '127.0.0.1');
await once(server, 'listening');
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
const errors: string[] = [];
page.on('pageerror', e => errors.push(e.message));
try {
  await page.goto(origin);
  await page.getByLabel('Benutzername').fill('Admin');
  await page
    .getByLabel('Passwort', { exact: true })
    .fill('synthetic-browser-admin-password');
  await page.getByRole('button', { name: 'Anmelden', exact: true }).click();
  await page.getByRole('button', { name: 'Kontoumsätze', exact: true }).click();
  const payment = page
    .locator('.ledger > article')
    .filter({ hasText: 'SYNTHETIC-PAYMENT' });
  await payment
    .locator('summary')
    .filter({ hasText: 'Admin: Budget zuordnen' })
    .click();
  await payment
    .getByLabel('Budget für vorläufige Zuordnung', { exact: true })
    .selectOption('groupB');
  await payment
    .getByLabel('Verantwortliche Person für vorläufige Zuordnung')
    .selectOption(member.id);
  await payment
    .getByRole('button', { name: 'Budget jetzt belasten · Beleg folgt' })
    .click();
  await expect(
    payment.getByRole('heading', { name: 'Budget zugeordnet · Beleg folgt' }),
  ).toBeVisible();
  assert.equal(store.accounts(2026).accounts[1].spentCents, 12345);
  assert.equal(store.snapshot().missing.length, 1);
  await page.getByRole('button', { name: 'Konten', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: /Noch verfügbar im Budgetjahr/ }),
  ).toBeVisible();
  for (const width of [320, 390, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
      'horizontal overflow',
    );
  }
  assert.deepEqual(errors, []);
  console.log(
    'Pending allocation UI passed: admin assignment, missing-evidence visibility, annual summary and 320/390/1280px layout.',
  );
} finally {
  await browser.close();
  await new Promise<void>(r => server.close(() => r()));
  store.db.close();
  rmSync(dir, { recursive: true, force: true });
}
