import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { chromium, expect } from '@playwright/test';

import type { Config } from '../src/domain.ts';
import { portalServer } from '../src/server.ts';
import { createStore } from '../src/store.ts';
const dir = mkdtempSync(join(tmpdir(), 'ag-deposit-ui-'));
const config = JSON.parse(
  readFileSync('config.example.json', 'utf8'),
) as Config;
const store = createStore(join(dir, 'db.sqlite'), config);
store.addUser('Example', 'member', 'groupD', 'synthetic-deposit-ui-password');
const member = store.users()[0];
store.importTransactions('synthetic', [
  { id: 'one', date: '2026-12-01', amountCents: -2000, payee: 'Example store' },
  { id: 'two', date: '2026-12-02', amountCents: -1000, payee: 'Example store' },
  {
    id: 'incoming',
    date: '2026-12-20',
    amountCents: 600,
    payee: 'Example refund',
  },
]);
for (const [id, amount, deposit] of [
  ['one', 2000, 500],
  ['two', 1000, 100],
] as const) {
  const doc = store.upload(
    member,
    `example-${id}.pdf`,
    Buffer.from('%PDF-1.4\nsynthetic ' + id),
    {
      kind: 'group',
      fund: 'groupD',
      responsible: member.id,
      costTag: 'software',
      eligible: true,
      budgetYear: 2026,
    },
  ).id;
  store.finishJob(doc, '', {
    amountCents: amount,
    depositCents: deposit,
    date: '2026-12-01',
  });
  store.link(member, doc, store.get(doc).version, [
    { transactionId: id, amount },
  ]);
}
const origin = 'http://127.0.0.1:5018';
const server = portalServer(store, config, {
  origin,
  secure: false,
  publicDir: resolve('dist/public'),
});
server.listen(5018, '127.0.0.1');
await once(server, 'listening');
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
const errors: string[] = [];
page.on('pageerror', e => errors.push(e.message));
try {
  await page.goto(origin);
  await page.getByLabel('Benutzername').fill('Example');
  await page
    .getByLabel('Passwort', { exact: true })
    .fill('synthetic-deposit-ui-password');
  await page.getByRole('button', { name: 'Anmelden', exact: true }).click();
  await page.getByRole('button', { name: 'Konten', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'Pfand und Rückzahlungen' }),
  ).toBeVisible();
  await page.getByLabel('Pfandrückzahlung in Cent example-one.pdf').fill('500');
  await page
    .getByLabel('Eingegangene Pfandrückzahlung', { exact: true })
    .selectOption('incoming');
  await expect(
    page.getByRole('button', { name: 'Pfandrückzahlung verbuchen' }),
  ).toBeDisabled();
  await page.getByLabel('Pfandrückzahlung in Cent example-two.pdf').fill('100');
  await page
    .getByRole('button', { name: 'Pfandrückzahlung verbuchen' })
    .click();
  await expect(
    page.locator('summary').filter({ hasText: 'Verbuchte Pfandrückzahlungen' }),
  ).toBeVisible();
  assert.equal(store.depositRefunds().length, 1);
  assert.equal(store.accounts(2026).accounts[3].spentCents, 2400);
  for (const width of [320, 390, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
      'horizontal overflow',
    );
  }
  await page
    .locator('summary')
    .filter({ hasText: 'Verbuchte Pfandrückzahlungen' })
    .click();
  await page
    .getByLabel('Diese Pfandzuordnung aufheben; Bankumsatz bleibt erhalten')
    .check();
  await page
    .getByRole('button', { name: 'Pfandzuordnung aufheben', exact: true })
    .click();
  await expect(
    page.getByLabel('Pfandrückzahlung in Cent example-one.pdf'),
  ).toBeVisible();
  assert.equal(store.depositRefunds().length, 0);
  assert.equal(store.accounts(2026).accounts[3].spentCents, 3000);
  assert.deepEqual(errors, []);
  console.log(
    'Deposit UI passed: combined incoming payment, strict total, budget correction, undo and 320/390/1280px layout.',
  );
} finally {
  await browser.close();
  await new Promise<void>(r => server.close(() => r()));
  store.db.close();
  rmSync(dir, { recursive: true, force: true });
}
