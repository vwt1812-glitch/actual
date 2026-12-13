import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { chromium, expect } from '@playwright/test';

import { portalServer } from '../src/server.ts';
import { createStore } from '../src/store.ts';
import { processOne } from '../src/workers.ts';

const directory = mkdtempSync(join(tmpdir(), 'ag-multi-ui-'));
const config = JSON.parse(readFileSync('config.example.json', 'utf8'));
const store = createStore(join(directory, 'db.sqlite'), config);
store.addUser('Example', 'admin', 'groupD', 'example-multi-browser-password');
const actor = store.users()[0];
const upload = store.upload(
  actor,
  'combined-invoices.pdf',
  Buffer.from('%PDF-1.4 synthetic combined example'),
);
await processOne(
  store,
  async () =>
    'Verkauft von First Supplier Ltd.\nRechnungsnummer TEST-BAG\nRechnungsdatum 29.11.2026\nZahlbetrag 15,29 EUR\fRechnungsnummer TEST-BAG\nSeite 2\fVerkauft von Second Supplier Ltd.\nRechnungsnummer TEST-MIC\nRechnungsdatum 29.11.2026\nZahlbetrag 15,95 EUR',
);
const doc = store.get(upload.id);
store.update(actor, [
  {
    id: doc.id,
    version: doc.version,
    assignment: {
      responsible: actor.id,
      fund: 'groupD',
      costTag: 'software',
      kind: 'group',
      eligible: true,
      budgetYear: 2026,
    },
  },
]);
store.importTransactions('simulation', [
  {
    id: 'combined-payment',
    date: '2026-11-30',
    payee: 'Second Supplier Ltd.',
    notes: 'TEST-MIC',
    amountCents: -3124,
  },
]);
const origin = 'http://127.0.0.1:5013';
const server = portalServer(store, config, {
  origin,
  publicDir: resolve('dist/public'),
  secure: false,
});
server.listen(5013, '127.0.0.1');
await once(server, 'listening');
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
const errors: string[] = [];
page.on('pageerror', error => errors.push(error.message));
try {
  await page.goto(origin);
  await page.getByLabel('Benutzername').fill('Example');
  await page
    .getByLabel('Passwort', { exact: true })
    .fill('example-multi-browser-password');
  await page.getByRole('button', { name: 'Anmelden', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: '2 Rechnungen in dieser PDF' }),
  ).toBeVisible();
  await expect(
    page
      .locator('.invoice-items')
      .first()
      .getByText('TEST-BAG', { exact: true }),
  ).toBeVisible();
  await expect(
    page
      .locator('.invoice-items')
      .first()
      .getByText('TEST-MIC', { exact: true }),
  ).toBeVisible();
  await expect(page.locator('.invoice-items').first()).toContainText('31,24');
  await page
    .getByText('Rechnungsdaten und Kontozuordnung', { exact: true })
    .click();
  await page.getByLabel('Betrag Rechnung 1', { exact: true }).fill('1530');
  await page
    .getByRole('button', { name: 'Rechnungsdaten speichern', exact: true })
    .click();
  await expect(page.locator('.invoice-items').first()).toContainText('31,25');
  assert.equal(store.get(doc.id).fields.amountCents, 3125);
  await page
    .getByText('Rechnungsdaten und Kontozuordnung', { exact: true })
    .click();
  await page.getByLabel('Betrag Rechnung 1', { exact: true }).fill('1529');
  await page
    .getByRole('button', { name: 'Rechnungsdaten speichern', exact: true })
    .click();
  await expect(page.locator('.invoice-items').first()).toContainText('31,24');
  for (const width of [320, 390, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    );
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({
    path: 'test-results/multi-invoice-mobile.png',
    fullPage: true,
  });
  await page
    .getByText('Rechnungsdaten und Kontozuordnung', { exact: true })
    .click();
  await page
    .getByText('Teilzahlungen / Sammelerstattung aufteilen', { exact: true })
    .click();
  const partialAmounts = page.getByLabel('Teilbetrag in Cent', { exact: true });
  await expect(partialAmounts).toHaveCount(2);
  await expect(partialAmounts.nth(0)).toHaveValue('1529');
  await expect(partialAmounts.nth(1)).toHaveValue('1595');
  await page
    .getByRole('combobox', { name: 'Umsatz auswählen', exact: true })
    .selectOption('combined-payment');
  await page
    .getByRole('button', { name: 'Verknüpfung bestätigen', exact: true })
    .click();
  await expect(page.locator('.receipt-status')).toContainText(
    'Mit Zahlung verknüpft',
  );
  assert.equal(
    store
      .links()
      .filter(link => link.document === doc.id)
      .reduce((sum, link) => sum + link.amount, 0),
    3124,
  );
  assert.deepEqual(errors, []);
  console.log(
    'Combined invoice UI passed: both invoices, total, editable parts, correct bank link and 320/390/1280px layout.',
  );
} finally {
  await browser.close();
  await new Promise<void>(resolve => server.close(() => resolve()));
  store.db.close();
  rmSync(directory, { recursive: true, force: true });
}
