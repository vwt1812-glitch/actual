import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { chromium, expect } from '@playwright/test';

import type { Config } from '../src/domain.ts';
import { portalServer } from '../src/server.ts';
import { createStore } from '../src/store.ts';
const dir = mkdtempSync(join(tmpdir(), 'ag-noninvoice-ui-'));
const config = JSON.parse(
  readFileSync('config.example.json', 'utf8'),
) as Config;
config.costTags.push({
  tag: 'mw-personal',
  label: 'Notwendiges Personal',
  status: 'eligible',
  selectable: true,
  approval: 'yes',
});
const store = createStore(join(dir, 'db.sqlite'), config);
store.addUser('Example', 'member', 'groupD', 'synthetic-browser-password');
store.addUser(
  'Admin',
  'admin',
  'agGeneral',
  'synthetic-admin-browser-password',
);
store.importTransactions('synthetic', [
  {
    id: 'salary-dec',
    date: '2026-12-01',
    amountCents: -12345,
    payee: 'Synthetic employee',
    notes: 'Personal Dezember',
  },
  {
    id: 'salary-jan',
    date: '2027-01-03',
    amountCents: -12345,
    payee: 'Synthetic employee',
    notes: 'Personal Januar',
  },
]);
const origin = 'http://127.0.0.1:5014';
const server = portalServer(store, config, {
  origin,
  secure: false,
  publicDir: resolve('dist/public'),
});
server.listen(5014, '127.0.0.1');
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
    .fill('synthetic-browser-password');
  await page.getByRole('button', { name: 'Anmelden', exact: true }).click();
  await page.getByRole('button', { name: 'Kontoumsätze', exact: true }).click();
  const december = page
    .locator('.ledger > article')
    .filter({ hasText: 'Personal Dezember' });
  await december
    .locator('summary')
    .filter({ hasText: 'Ohne neue Rechnung zuordnen' })
    .click();
  await december.getByLabel('Bestehende Grundlage').selectOption('new');
  await december.getByLabel('Kurze Bezeichnung').fill('Mitarbeit Vertrag SIM');
  await december
    .getByLabel('Vertrags-/Beschlussreferenz und Aufbewahrungsort')
    .fill('Vertrag SIM, geschütztes Personalarchiv');
  await december.getByLabel('Gültig ab').fill('2026-05-01');
  await december
    .getByRole('button', { name: 'Grundlage speichern', exact: true })
    .click();
  await expect(
    december.getByLabel('Leistungs-/Abrechnungsmonat'),
  ).toBeVisible();
  await december
    .getByLabel('Positivlisten-Kategorie')
    .selectOption('mw-personal');
  await december
    .getByLabel('Abrechnungs-/Tätigkeitsnachweis: Referenz und Zahlungsgrund')
    .fill('Abrechnung SIM Dezember, Original im Personalarchiv');
  await december
    .getByRole('button', {
      name: 'Zahlung ohne Rechnung der Gruppierung zuordnen',
      exact: true,
    })
    .click();
  await expect(
    december.getByRole('heading', { name: /Ohne Rechnung zugeordnet/ }),
  ).toBeVisible();
  assert.equal(store.directExpenses().length, 1);
  assert.equal(store.accounts(2026).accounts[3].spentCents, 12345);
  const january = page
    .locator('.ledger > article')
    .filter({ hasText: 'Personal Januar' });
  await january
    .locator('summary')
    .filter({ hasText: 'Ohne neue Rechnung zuordnen' })
    .click();
  await january
    .getByLabel('Bestehende Grundlage')
    .selectOption(store.expenseBases()[0].id);
  await january
    .getByLabel('Positivlisten-Kategorie')
    .selectOption('mw-personal');
  await january
    .getByLabel('Abrechnungs-/Tätigkeitsnachweis: Referenz und Zahlungsgrund')
    .fill('Abrechnung SIM Dezember unverändert, Januarzahlung');
  await january
    .getByLabel(
      'Angaben gegenüber der letzten ordnungsgemäßen Abrechnung unverändert; deren Referenz ist oben angegeben',
    )
    .check();
  for (const width of [320, 390, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
      'horizontal overflow',
    );
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({
    path: 'test-results/non-invoice-mobile.png',
    fullPage: true,
  });
  await january
    .getByRole('button', {
      name: 'Zahlung ohne Rechnung der Gruppierung zuordnen',
      exact: true,
    })
    .click();
  await expect(
    january.getByRole('heading', { name: /Ohne Rechnung zugeordnet/ }),
  ).toBeVisible();
  assert.equal(store.expenseBases().length, 1);
  await december
    .getByLabel('Diese Zuordnung aufheben; Bankumsatz bleibt erhalten')
    .check();
  await december
    .getByRole('button', { name: 'Zuordnung aufheben', exact: true })
    .click();
  await expect(
    december.getByText('Beleg fehlt', { exact: true }),
  ).toBeVisible();
  assert.equal(store.transactions().length, 2);
  assert.equal(store.documents().length, 0);
  assert.equal(store.accounts(2026).accounts[3].spentCents, 0);
  const adminPage = await browser.newPage({
    viewport: { width: 390, height: 844 },
  });
  adminPage.on('pageerror', error => errors.push(error.message));
  await adminPage.goto(origin);
  await adminPage.getByLabel('Benutzername').fill('Admin');
  await adminPage
    .getByLabel('Passwort', { exact: true })
    .fill('synthetic-admin-browser-password');
  await adminPage
    .getByRole('button', { name: 'Anmelden', exact: true })
    .click();
  await adminPage
    .getByRole('button', { name: 'Kontoumsätze', exact: true })
    .click();
  const adminPayment = adminPage
    .locator('.ledger > article')
    .filter({ hasText: 'Personal Dezember' });
  await adminPayment
    .locator('summary')
    .filter({ hasText: 'Ohne neue Rechnung zuordnen' })
    .click();
  await adminPayment.getByLabel('Bestehende Grundlage').selectOption('new');
  await expect(
    adminPayment.getByLabel('Gruppierung', { exact: true }),
  ).toHaveValue('');
  await adminPayment.getByLabel('Kurze Bezeichnung').fill('Admin Referenz SIM');
  await adminPayment
    .getByLabel('Vertrags-/Beschlussreferenz und Aufbewahrungsort')
    .fill('SIM, externes geschütztes Archiv');
  await expect(
    adminPayment.getByRole('button', {
      name: 'Grundlage speichern',
      exact: true,
    }),
  ).toBeDisabled();
  await adminPayment
    .getByLabel('Gruppierung', { exact: true })
    .selectOption('groupA');
  await adminPayment
    .getByRole('button', { name: 'Grundlage speichern', exact: true })
    .click();
  await expect(
    adminPayment.getByLabel('Leistungs-/Abrechnungsmonat'),
  ).toBeVisible();
  assert(store.expenseBases().some(row => row.fund === 'groupA'));
  await adminPage.close();
  await december
    .locator('summary')
    .filter({ hasText: 'Ohne neue Rechnung zuordnen' })
    .click();
  await december
    .getByLabel('Bestehende Grundlage')
    .selectOption(store.expenseBases().find(row => row.fund === 'groupD')!.id);
  await december
    .getByLabel('Positivlisten-Kategorie')
    .selectOption('mw-personal');
  await december
    .getByLabel('Abrechnungs-/Tätigkeitsnachweis: Referenz und Zahlungsgrund')
    .fill('Nachweis SIM nach ausdrücklicher Korrektur neu zugeordnet');
  await december
    .getByRole('button', {
      name: 'Zahlung ohne Rechnung der Gruppierung zuordnen',
      exact: true,
    })
    .click();
  await expect(
    december.getByLabel('Diese Zuordnung aufheben; Bankumsatz bleibt erhalten'),
  ).not.toBeChecked();
  assert.equal(store.accounts(2026).accounts[3].spentCents, 12345);
  assert.deepEqual(errors, []);
  console.log(
    'Non-invoice UI passed: contract creation/reuse, classification, monthly references, group debit, correction and 320/390/1280px layout.',
  );
} finally {
  await browser.close();
  await new Promise<void>(r => server.close(() => r()));
  store.db.close();
  rmSync(dir, { recursive: true, force: true });
}
