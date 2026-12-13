import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { chromium, expect } from '@playwright/test';

import { bankFileService } from '../src/bank-file-service.ts';
import { mergeCostGuide } from '../src/config.ts';
import { portalServer } from '../src/server.ts';
import { createStore } from '../src/store.ts';
import { processOne } from '../src/workers.ts';
const directory = mkdtempSync(join(tmpdir(), 'ag-browser-'));
const config = mergeCostGuide({
  ...JSON.parse(readFileSync('config.example.json', 'utf8')),
  costGuide: 'city-2014',
});
let fundingDate = new Date('2026-12-03T12:00:00Z');
const store = createStore(join(directory, 'test.sqlite'), config, {
  now: () => fundingDate,
});
for (let i = 0; i < 5; i++) {
  store.addUser(
    `Demo ${i + 1}`,
    i === 0 ? 'admin' : 'member',
    config.funds[Math.min(i, 3)].key,
    `demo-only-password-${i + 1}`,
  );
}
store.importTransactions('sim', [
  {
    id: 'sim-office',
    date: '2026-12-01',
    amountCents: -8490,
    payee: 'Bürobedarf Beispiel',
    notes: 'Rechnung SIM-2026-12',
  },
]);
const server = portalServer(store, config, {
  origin: 'http://127.0.0.1:5011',
  secure: false,
  publicDir: resolve(process.env.PORTAL_BUILD_DIR || 'dist', 'public'),
  bankFiles: bankFileService(store, config, {
    extract: async () =>
      `Sparkasse Beispiel\nIBAN: DE02120300000000202051\n03.12.2026 03.12.2026 Demo PDF | SIM-PDF -40,00 EUR`,
  }),
});
server.listen(5011, '127.0.0.1');
await once(server, 'listening');
const browser = await chromium.launch({
  channel: process.env.PORTAL_BROWSER_CHANNEL || 'msedge',
  headless: true,
});
const out = process.env.PORTAL_PROOF_DIR || 'test-results';
mkdirSync(out, { recursive: true });
const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
const errors: string[] = [];
page.on('pageerror', e => errors.push(e.message));
try {
  await page.goto('http://127.0.0.1:5011');
  await page.getByLabel('Benutzername').fill('Demo 1');
  await page
    .getByLabel('Passwort', { exact: true })
    .fill('demo-only-password-1');
  await page.getByRole('button', { name: 'Anmelden', exact: true }).click();
  await page
    .getByRole('heading', { name: 'Belegeingang', exact: true })
    .waitFor();
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 844 });
    for (const button of await page
      .getByRole('navigation', { name: 'Bereiche' })
      .getByRole('button')
      .all()) {
      const box = await button.boundingBox();
      assert(
        box && box.x >= 0 && box.x + box.width <= width + 1 && box.height >= 44,
      );
    }
    assert.equal(
      await page
        .getByLabel('Upload-Kategorie der Positivliste', { exact: true })
        .evaluate(select => getComputedStyle(select).fontSize),
      '16px',
    );
  }
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: `${out}/mobile-inbox.png`, fullPage: true });
  // Valid single-page text PDF, entirely generated test content.
  const text =
    'BT /F1 14 Tf 40 700 Td (Rechnungsnummer: SIM-2026-12) Tj 0 -25 Td (Gesamt: 84,90 EUR) Tj 0 -25 Td (01.12.2026) Tj ET';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${text.length} >>\nstream\n${text}\nendstream`,
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  for (let i = 0; i < objects.length; i++) {
    offsets.push(pdf.length);
    pdf += `${i + 1} 0 obj\n${objects[i]}\nendobj\n`;
  }
  const xref = pdf.length;
  pdf += `xref\n0 6\n0000000000 65535 f \n${offsets
    .slice(1)
    .map(o => `${String(o).padStart(10, '0')} 00000 n \n`)
    .join('')}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  const file = {
    name: 'Demo-Rechnung.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from(pdf),
  };
  assert.equal(
    await page.getByLabel('Belege auswählen', { exact: true }).isEnabled(),
    true,
  );
  await page
    .getByLabel('Belege auswählen', { exact: true })
    .setInputFiles(file);
  assert.equal(store.documents().length, 0);
  await page
    .getByRole('button', { name: 'Belege hochladen', exact: true })
    .click();
  assert.equal(
    await page
      .getByLabel('Upload-Kategorie der Positivliste', { exact: true })
      .evaluate((select: HTMLSelectElement) => select.validity.valueMissing),
    true,
  );
  assert.equal(store.documents().length, 0);
  await page
    .getByLabel('Upload-Kategorie der Positivliste', { exact: true })
    .selectOption('mw-porto-telefon-edv');
  await page
    .getByRole('button', { name: 'Belege hochladen', exact: true })
    .click();
  await page.getByText('1 Belege gespeichert', { exact: false }).waitFor();
  const uploadCosts = page.getByLabel('Upload-Kategorie der Positivliste', {
    exact: true,
  });
  assert.equal(await uploadCosts.locator('option').count(), 25);
  assert.equal(
    await uploadCosts
      .locator(
        'option[value="mw-haushaltsklausur"],option[value="software"],option[value="mw-spenden"]',
      )
      .count(),
    0,
  );
  await uploadCosts.selectOption('mw-bewirtung');
  await page
    .getByText(
      'Intern nur Imbiss und Erfrischungsgetränke; bei Bewirtung Externer sind Ausnahmen möglich.',
      { exact: true },
    )
    .waitFor();
  await uploadCosts.selectOption('mw-porto-telefon-edv');
  await page
    .getByLabel('Belege auswählen', { exact: true })
    .setInputFiles([file, { ...file, name: 'Demo-Kopie.pdf' }]);
  await page
    .getByRole('button', { name: 'Belege hochladen', exact: true })
    .click();
  await page
    .getByText('0 Belege gespeichert · 2 Duplikate erkannt', { exact: true })
    .waitFor();
  assert.equal(store.documents().length, 1);
  await page.getByLabel('Belege auswählen', { exact: true }).setInputFiles({
    name: 'Ungueltig.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('not a PDF'),
  });
  await page
    .getByRole('button', { name: 'Belege hochladen', exact: true })
    .click();
  await page.getByRole('alert').filter({ hasText: 'Ungueltig.pdf' }).waitFor();
  await page
    .getByText('1 Dateien ausgewählt: Ungueltig.pdf', { exact: true })
    .waitFor();
  assert.equal(store.documents().length, 1);
  await page
    .getByLabel('Belege auswählen', { exact: true })
    .setInputFiles(file);
  await page
    .getByRole('button', { name: 'Belege hochladen', exact: true })
    .click();
  await page
    .getByText('0 Belege gespeichert · 1 Duplikate erkannt', { exact: true })
    .waitFor();
  assert.equal(await page.getByRole('alert').count(), 0);
  await processOne(
    store,
    async () =>
      'Rechnungsnummer: SIM-2026-12\nZahlbetrag: 84,90 EUR\nRechnungsdatum: 1 Dezember 2026\nVerkauft von: Bürobedarf Beispiel',
  );
  await page.getByText('Zahlung offen', { exact: true }).waitFor();
  await page.evaluate(() =>
    window.scrollTo(0, document.documentElement.scrollHeight),
  );
  const stickyNavigation = await page
    .getByRole('navigation', { name: 'Bereiche' })
    .boundingBox();
  assert(stickyNavigation && Math.abs(stickyNavigation.y) < 1);
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(page.locator('.receipt-assignment-panel')).not.toHaveAttribute(
    'open',
    '',
  );
  await expect(page.locator('.receipt-corrections')).not.toHaveAttribute(
    'open',
    '',
  );
  const compactCard = await page.locator('.receipt').boundingBox();
  assert(compactCard && compactCard.height < 500);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({
    path: `${out}/mobile-compact-inbox.png`,
    fullPage: true,
  });
  await page
    .getByLabel('Belege durchsuchen', { exact: true })
    .fill('keine-passende-rechnung');
  await expect(page.locator('.receipt')).toHaveCount(0);
  await page
    .getByRole('button', { name: 'Belegfilter zurücksetzen', exact: true })
    .click();
  await expect(page.locator('.receipt')).toHaveCount(1);
  await page.locator('.receipt-assignment-panel > summary').click();
  assert.equal(
    await page
      .getByRole('heading', { name: 'Gesamtkonto der AG', exact: true })
      .count(),
    0,
  );
  await page
    .getByLabel('Kostenart dieser Rechnung', { exact: true })
    .selectOption('mw-porto-telefon-edv');
  await page
    .getByLabel('Budget dieser Rechnung', { exact: true })
    .selectOption('shared');
  await page
    .getByRole('button', {
      name: 'Kategorie und Budget speichern',
      exact: true,
    })
    .click();
  await expect(page.locator('.receipt-budget')).toContainText(
    'Gemeinsam 2:1:1:1',
  );
  await page.locator('.receipt-assignment-panel > summary').click();
  await page
    .getByLabel('Budget dieser Rechnung', { exact: true })
    .selectOption('group');
  await page
    .getByRole('button', {
      name: 'Kategorie und Budget speichern',
      exact: true,
    })
    .click();
  await expect(page.locator('.receipt-budget')).toContainText('Politbande');
  await page.locator('.receipt-assignment-panel > summary').click();
  await page
    .getByText(
      'Bis zur Verknüpfung wird der Betrag als offener Beleg reserviert.',
      { exact: false },
    )
    .waitFor();
  await page.getByRole('button', { name: 'Konten', exact: true }).click();
  await page
    .getByRole('heading', { name: 'Gesamtkonto der AG', exact: true })
    .waitFor();
  await page
    .getByText('Anfangssaldo prüfen oder korrigieren', { exact: true })
    .click();
  await page.getByLabel('Anfangssaldo in Euro', { exact: true }).fill('0,00');
  await page
    .getByRole('button', {
      name: 'Bestätigten Anfangssaldo speichern',
      exact: true,
    })
    .click();
  await page
    .locator('.bank-balance')
    .getByText('-84,90 €', { exact: true })
    .waitFor();
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: `${out}/mobile-accounts.png`, fullPage: true });
  await page.getByRole('button', { name: 'Belegeingang', exact: true }).click();
  await page.getByLabel('Demo-Rechnung.pdf auswählen').check();
  await page
    .getByLabel(/^Positivlisten-Kategorie/)
    .selectOption('mw-porto-telefon-edv');
  await page
    .getByRole('button', { name: 'Zuordnung speichern', exact: true })
    .click();
  await page.getByText('Zuordnungen gespeichert.', { exact: true }).waitFor();
  await page
    .getByText('Rechnungsdaten und Kontozuordnung', { exact: true })
    .click();
  await page.getByLabel('Betrag in Cent', { exact: true }).fill('8490');
  await page
    .getByLabel('Empfänger', { exact: true })
    .fill('Bürobedarf Beispiel');
  await page
    .getByRole('button', { name: 'Rechnungsdaten speichern', exact: true })
    .click();
  await page
    .getByText('Rechnungsdaten und Kontozuordnung', { exact: true })
    .click();
  await page.getByLabel(/^Umsatz auswählen/).selectOption('sim-office');
  await page
    .getByRole('button', { name: 'Verknüpfung bestätigen', exact: true })
    .click();
  await page
    .getByText('Rechnungsdaten und Kontozuordnung', { exact: true })
    .click();
  await page.getByText(/^Verknüpft:/).waitFor();
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    ),
    false,
  );
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: `${out}/mobile-assigned.png`, fullPage: true });
  await page
    .getByRole('button', { name: 'Jahresprüfung', exact: true })
    .click();
  await page
    .getByRole('heading', { name: 'Monatliche Mittel', exact: true })
    .waitFor();
  await page
    .getByRole('button', { name: 'Förderzuordnungen prüfen', exact: true })
    .click();
  await page
    .getByText('Positivliste: förderfähig zugeordnet', { exact: true })
    .waitFor();
  assert.equal(
    await page
      .getByText('Tatsächliche Kontoausgaben', { exact: true })
      .locator('..')
      .getByText('84,90 €', { exact: true })
      .count(),
    1,
  );
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: `${out}/desktop-report.png`, fullPage: true });
  await page.getByRole('button', { name: 'Verwaltung', exact: true }).click();
  await page
    .getByRole('heading', {
      name: 'Konten und Standardgruppierungen',
      exact: true,
    })
    .waitFor();
  await page
    .getByRole('button', { name: 'Protokoll laden', exact: true })
    .click();
  await page.getByText('document.link', { exact: false }).waitFor();
  const csvHeader =
    'Auftragskonto;Buchungstag;Betrag;Begünstigter/Zahlungspflichtiger;Verwendungszweck;Währung\n';
  const firstRows =
    'DE02120300000000202051;15.11.2026;-12,34;Demo A;SIM-A;EUR\nDE02120300000000202051;20.11.2026;-20,00;Demo B;SIM-B;EUR\n';
  const uploadInput = page.getByLabel('Umsatzexport auswählen', {
    exact: true,
  });
  await expect(uploadInput).toBeEnabled();
  await uploadInput.setInputFiles({
    name: 'sparkasse-erster-export.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(csvHeader + firstRows),
  });
  await page
    .getByRole('heading', { name: /sparkasse-erster-export\.csv/ })
    .waitFor();
  await page
    .getByRole('button', { name: 'Geprüfte Umsätze buchen', exact: true })
    .click();
  await page
    .getByText('2 neu · 0 bereits vorhanden.', { exact: false })
    .waitFor();
  await expect(uploadInput).toBeEnabled();
  await uploadInput.setInputFiles({
    name: 'sparkasse-ueberlappung.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(
      csvHeader +
        firstRows +
        'DE02120300000000202051;02.12.2026;-30,00;Demo C;SIM-C;EUR\n',
    ),
  });
  await page
    .getByRole('heading', { name: /sparkasse-ueberlappung\.csv/ })
    .waitFor();
  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    ),
    false,
  );
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({
    path: `${out}/mobile-bank-preview.png`,
    fullPage: true,
  });
  await page
    .getByRole('button', { name: 'Geprüfte Umsätze buchen', exact: true })
    .click();
  await page
    .getByText('1 neu · 2 bereits vorhanden.', { exact: false })
    .waitFor();
  assert.equal(store.transactions().length, 4);
  await expect(uploadInput).toBeEnabled();
  await uploadInput.setInputFiles({
    name: 'sparkasse-umsatz.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('%PDF-1.4 synthetic bank file'),
  });
  await page.getByRole('heading', { name: /sparkasse-umsatz\.pdf/ }).waitFor();
  assert.equal(
    await page
      .getByRole('button', { name: 'Geprüfte Umsätze buchen', exact: true })
      .isDisabled(),
    true,
  );
  await page
    .getByLabel('Entscheidung Umsatz 1', { exact: true })
    .selectOption('new');
  await page
    .getByRole('button', { name: 'Geprüfte Umsätze buchen', exact: true })
    .click();
  await page
    .getByText('1 neu · 0 bereits vorhanden.', { exact: false })
    .waitFor();
  assert.equal(store.transactions().length, 5);
  fundingDate = new Date('2026-12-29T12:00:00Z');
  await expect(uploadInput).toBeEnabled();
  await uploadInput.setInputFiles({
    name: 'sparkasse-zuschuss-gebuehren.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(
      csvHeader +
        'DE02120300000000202051;15.11.2026;37576,00;Stadt Beispiel;Zuschuss Mai bis November 2026;EUR\nDE02120300000000202051;30.11.2026;-11,90;Sparkasse;Kontofuehrungsgebuehren November;EUR\nDE02120300000000202051;28.11.2026;5368,00;Stadt Beispiel;Zuschuss Dezember 2026;EUR\nDE02120300000000202051;28.12.2026;5368,00;Stadt Beispiel;Zuschuss Januar 2027;EUR\n',
    ),
  });
  await page
    .getByRole('heading', { name: /sparkasse-zuschuss-gebuehren\.csv/ })
    .waitFor();
  await page
    .getByRole('button', { name: 'Geprüfte Umsätze buchen', exact: true })
    .click();
  await page
    .getByText('4 neu · 0 bereits vorhanden.', { exact: false })
    .waitFor();
  const payment = store.transactions().find(t => t.amountCents === 3757600)!;
  const decemberPayment = store
    .transactions()
    .find(t => t.amountCents === 536800 && t.date === '2026-11-28')!;
  const mayNovember = page.getByRole('group', {
    name: '2026-05 – 2026-11',
    exact: true,
  });
  const december = page.getByRole('group', {
    name: '2026-12 – 2026-12',
    exact: true,
  });
  await december
    .getByLabel('Eingegangenen Stadtzuschuss auswählen', { exact: true })
    .selectOption(decemberPayment.id);
  await mayNovember
    .getByLabel('Eingegangenen Stadtzuschuss auswählen', { exact: true })
    .selectOption(payment.id);
  assert.equal(
    await december
      .getByLabel('Eingegangenen Stadtzuschuss auswählen', { exact: true })
      .inputValue(),
    decemberPayment.id,
  );
  await mayNovember
    .getByRole('button', {
      name: 'Zahlung diesem Förderzeitraum zuordnen',
      exact: true,
    })
    .click();
  await page
    .getByRole('button', { name: 'Zuschusszuordnung lösen', exact: true })
    .waitFor();
  assert.equal(store.financing().periods[0].remainingCents, 0);
  await december
    .getByLabel('Eingegangenen Stadtzuschuss auswählen', { exact: true })
    .selectOption(decemberPayment.id);
  await december
    .getByRole('button', {
      name: 'Zahlung diesem Förderzeitraum zuordnen',
      exact: true,
    })
    .click();
  await december
    .getByRole('button', { name: 'Zuschusszuordnung lösen', exact: true })
    .waitFor();
  assert.equal(store.financing().periods[1].remainingCents, 0);
  const january = page.getByRole('group', {
    name: '2027-01 – 2027-01',
    exact: true,
  });
  await january.getByText('Kommender Fördermonat', { exact: false }).waitFor();
  const januaryPayment = store
    .transactions()
    .find(t => t.amountCents === 536800 && t.date === '2026-12-28')!;
  await january
    .getByLabel('Eingegangenen Stadtzuschuss auswählen', { exact: true })
    .selectOption(januaryPayment.id);
  await january
    .getByRole('button', {
      name: 'Zahlung diesem Förderzeitraum zuordnen',
      exact: true,
    })
    .click();
  await january
    .getByRole('button', { name: 'Zuschusszuordnung lösen', exact: true })
    .waitFor();
  assert.equal(store.financing().periods[2].isUpcoming, true);
  assert.equal(store.financing().periods[2].remainingCents, 0);
  assert.equal(
    store.report(2026).find(row => row.transaction.id === januaryPayment.id)
      ?.transaction.date,
    '2026-12-28',
  );
  fundingDate = new Date('2026-12-31T23:00:00Z');
  await page
    .getByRole('button', { name: 'Aktualisieren', exact: true })
    .click();
  await page
    .getByRole('group', { name: '2027-01 – 2027-01', exact: true })
    .waitFor();
  assert.equal(store.financing().periods[2].expectedCents, 536800);
  assert.equal(store.financing().periods[2].receivedCents, 536800);
  assert.equal(store.financing().periods[2].isUpcoming, false);
  assert.equal(store.financing().periods[3].receivedCents, 0);
  assert.equal(store.financing().periods[3].isUpcoming, true);
  assert.equal(store.transactions().length, 9);
  const adminUser = store.users().find(user => user.role === 'admin')!;
  for (const [index, amount] of [1000, 2000].entries()) {
    const doc = store.upload(
      adminUser,
      `Sammelrechnung-${index + 1}.pdf`,
      Buffer.from(`%PDF-1.4 synthetic combined ${index}`),
    ).id;
    store.update(adminUser, [
      {
        id: doc,
        version: 1,
        fields: { amountCents: amount, date: '2026-12-02' },
        assignment: {
          responsible: adminUser.id,
          fund: 'groupA',
          kind: 'group',
          eligible: false,
          costTag: 'mw-porto-telefon-edv',
          budgetYear: 2026,
        },
      },
    ]);
  }
  await page.getByRole('button', { name: 'Belegeingang', exact: true }).click();
  await page
    .getByRole('button', { name: 'Aktualisieren', exact: true })
    .click();
  await expect(page.getByLabel('Demo-Rechnung.pdf auswählen')).toBeDisabled();
  await page
    .getByLabel('Sammelrechnung-1.pdf auswählen', { exact: true })
    .check();
  const batch = page.locator('.batch-payment');
  const batchLink = page.getByRole('button', {
    name: 'Ausgewählte Belege mit Sammelzahlung verknüpfen',
    exact: true,
  });
  await expect(batch).toContainText('10,00 €');
  await expect(batchLink).toBeDisabled();
  await page
    .getByLabel('Sammelrechnung-2.pdf auswählen', { exact: true })
    .check();
  await expect(batch).toContainText('30,00 €');
  await expect(batchLink).toBeDisabled();
  const combinedPayment = store
    .transactions()
    .find(transaction => transaction.payee === 'Demo C')!;
  await page
    .getByLabel('Sammelzahlung auswählen', { exact: true })
    .selectOption(combinedPayment.id);
  await expect(batch).toContainText('Differenz: 0,00 €');
  await page
    .getByLabel(/^Positivlisten-Kategorie/)
    .selectOption('mw-porto-telefon-edv');
  await page
    .getByRole('button', { name: 'Zuordnung speichern', exact: true })
    .click();
  await page.getByText('Zuordnungen gespeichert.', { exact: true }).waitFor();
  await expect(
    page.getByLabel('Sammelrechnung-1.pdf auswählen', { exact: true }),
  ).toBeChecked();
  await expect(
    page.getByLabel('Sammelrechnung-2.pdf auswählen', { exact: true }),
  ).toBeChecked();
  await expect(batchLink).toBeEnabled();
  assert.equal(
    store.links().filter(link => link.transactionId === combinedPayment.id)
      .length,
    0,
  );
  await batch.screenshot({ path: `${out}/mobile-batch-payment.png` });
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    ),
    false,
  );
  await batchLink.click();
  await page
    .getByText('Ausgewählte Belege mit Sammelzahlung verknüpft.', {
      exact: true,
    })
    .waitFor();
  assert.equal(
    store.links().filter(link => link.transactionId === combinedPayment.id)
      .length,
    2,
  );
  await page.getByRole('button', { name: 'Kontoumsätze', exact: true }).click();
  const combinedRow = page.getByRole('article').filter({ hasText: 'Demo C' });
  await expect(page.locator('.ledger > article').first()).toContainText(
    '2026-12-28',
  );
  const displayedDates = await page
    .locator('.ledger > article > div:first-child > p')
    .allTextContents();
  const dates = displayedDates.map(
    text => text.match(/\d{4}-\d{2}-\d{2}/)?.[0] || '',
  );
  assert.deepEqual(dates, [...dates].sort().reverse());
  await page
    .getByLabel('Umsätze durchsuchen', { exact: true })
    .fill('Sammelrechnung-1');
  await expect(page.locator('.ledger > article')).toHaveCount(1);
  await page
    .getByRole('button', { name: 'Umsatzfilter zurücksetzen', exact: true })
    .click();
  await page
    .getByLabel('Umsätze anzeigen', { exact: true })
    .selectOption('income');
  await expect(page.locator('.ledger > article')).toHaveCount(3);
  await page
    .getByRole('button', { name: 'Umsatzfilter zurücksetzen', exact: true })
    .click();
  await expect(
    combinedRow.getByRole('heading', {
      name: 'Verknüpfte Rechnungen',
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    combinedRow.getByRole('link', {
      name: 'Sammelrechnung-1.pdf',
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    combinedRow.getByRole('link', {
      name: 'Sammelrechnung-2.pdf',
      exact: true,
    }),
  ).toBeVisible();
  await combinedRow.locator('summary').click();
  await combinedRow
    .locator('summary')
    .filter({ hasText: 'Summe stimmt' })
    .waitFor();
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({
    path: `${out}/mobile-combined-receipts.png`,
    fullPage: true,
  });
  await page.getByRole('button', { name: 'Konten', exact: true }).click();
  await page.getByLabel('Budgetjahr anzeigen', { exact: true }).fill('2026');
  const generalAccount = page.locator('.virtual-accounts article').filter({
    has: page.getByRole('heading', { name: 'AG Allgemein', exact: true }),
  });
  await generalAccount.locator('.account-entries summary').click();
  await expect(generalAccount.locator('.account-entries')).toContainText(
    'Kontoführungsgebühr · -11,90 €',
  );
  const groupAccount = page.locator('.virtual-accounts article').filter({
    has: page.getByRole('heading', { name: 'Politbande', exact: true }),
  });
  await groupAccount.locator('.account-entries summary').click();
  await expect(
    groupAccount.getByRole('link', {
      name: 'Sammelrechnung-1.pdf',
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    groupAccount.getByRole('link', {
      name: 'Sammelrechnung-2.pdf',
      exact: true,
    }),
  ).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    ),
    false,
  );
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({
    path: `${out}/mobile-account-expenses.png`,
    fullPage: true,
  });
  await page.getByRole('button', { name: 'Verwaltung', exact: true }).click();
  assert.equal(
    store.fundExpenses(2026).find(f => f.key === 'agGeneral')?.spentCents,
    1190,
  );
  const funding = page
    .getByRole('heading', {
      name: 'Stadtzuschüsse und Bankgebühren',
      exact: true,
    })
    .locator('..');
  await funding.screenshot({ path: `${out}/mobile-financing.png` });
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    ),
    false,
  );
  await page
    .getByRole('button', { name: 'Fehlerkennung korrigieren', exact: true })
    .click();
  await page
    .getByRole('button', { name: 'Als Bankgebühr zuordnen', exact: true })
    .waitFor();
  assert.equal(
    store.fundExpenses(2026).find(f => f.key === 'agGeneral')?.spentCents,
    0,
  );
  await page
    .getByRole('button', { name: 'Als Bankgebühr zuordnen', exact: true })
    .click();
  await page
    .getByRole('button', { name: 'Fehlerkennung korrigieren', exact: true })
    .waitFor();
  await page.setViewportSize({ width: 1280, height: 900 });
  assert.equal(
    await page
      .getByRole('button', { name: 'Konto speichern', exact: true })
      .count(),
    5,
  );
  await page.getByRole('button', { name: 'Abmelden', exact: true }).click();
  await page.getByLabel('Benutzername').fill('Demo 2');
  await page
    .getByLabel('Passwort', { exact: true })
    .fill('demo-only-password-2');
  await page.getByRole('button', { name: 'Anmelden', exact: true }).click();
  await page
    .getByRole('heading', { name: 'Belegeingang', exact: true })
    .waitFor();
  await page.getByLabel('Alle anzeigen', { exact: true }).check();
  assert.equal(
    await page.getByLabel('Demo-Rechnung.pdf auswählen').isDisabled(),
    true,
  );
  assert.equal(
    await page.getByLabel('Belege auswählen', { exact: true }).isEnabled(),
    true,
  );
  await page
    .getByLabel('Upload-Kategorie der Positivliste', { exact: true })
    .selectOption('mw-porto-telefon-edv');
  await page
    .getByLabel('Upload-Kostenträger', { exact: true })
    .selectOption('general');
  await page.getByLabel('Belege auswählen', { exact: true }).setInputFiles({
    ...file,
    name: 'Demo-AG.pdf',
    buffer: Buffer.concat([file.buffer, Buffer.from('\n')]),
  });
  await page
    .getByRole('button', { name: 'Belege hochladen', exact: true })
    .click();
  await page.getByText('1 Belege gespeichert', { exact: false }).waitFor();
  assert.equal(
    store.documents().find(doc => doc.name === 'Demo-AG.pdf')?.assignment?.fund,
    'agGeneral',
  );
  await page
    .getByLabel('Upload-Kostenträger', { exact: true })
    .selectOption('group');
  await page.getByLabel('Belege auswählen', { exact: true }).setInputFiles({
    ...file,
    name: 'Demo-Gruppe.pdf',
    buffer: Buffer.concat([file.buffer, Buffer.from('\n\n')]),
  });
  await page
    .getByRole('button', { name: 'Belege hochladen', exact: true })
    .click();
  await page.getByLabel('Demo-Gruppe.pdf auswählen').waitFor();
  assert.equal(
    store.documents().find(doc => doc.name === 'Demo-Gruppe.pdf')?.assignment
      ?.fund,
    config.funds[1].key,
  );
  const correctionRow = page
    .locator('.receipt')
    .filter({ hasText: 'Demo-Gruppe.pdf' });
  await correctionRow.locator('.receipt-corrections > summary').click();
  await correctionRow
    .getByRole('button', { name: 'Zuordnung aufheben', exact: true })
    .click();
  await correctionRow
    .getByRole('button', { name: 'Abbrechen', exact: true })
    .click();
  assert(
    store.documents().find(doc => doc.name === 'Demo-Gruppe.pdf')?.assignment,
  );
  await correctionRow
    .getByRole('button', { name: 'Zuordnung aufheben', exact: true })
    .click();
  await correctionRow
    .getByRole('button', { name: 'Aufheben bestätigen', exact: true })
    .click();
  await correctionRow.locator('.receipt-corrections > summary').click();
  await expect(
    correctionRow.getByRole('button', {
      name: 'Zuordnung aufheben',
      exact: true,
    }),
  ).toBeDisabled();
  assert.equal(
    store.documents().find(doc => doc.name === 'Demo-Gruppe.pdf')?.assignment,
    null,
  );
  await correctionRow
    .getByRole('button', { name: 'Beleg löschen', exact: true })
    .click();
  await correctionRow
    .getByRole('button', { name: 'Löschen bestätigen', exact: true })
    .click();
  await expect(correctionRow).toHaveCount(0);
  assert.equal(store.snapshot().trash.length, 1);
  await page.locator('.receipt-trash summary').click();
  await page
    .getByRole('button', { name: 'Beleg wiederherstellen', exact: true })
    .click();
  await expect(correctionRow).toHaveCount(1);
  assert.equal(store.snapshot().trash.length, 0);
  assert.equal(
    store.documents().find(doc => doc.name === 'Demo-Gruppe.pdf')?.assignment,
    null,
  );
  await page.setViewportSize({ width: 320, height: 740 });
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    ),
    false,
  );
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({
    path: `${out}/mobile-shared-320.png`,
    fullPage: true,
  });
  assert.deepEqual(errors, []);
  await page
    .getByRole('button', { name: 'Passwort und Konto', exact: true })
    .click();
  await page
    .getByRole('heading', { name: 'Mein Konto', exact: true })
    .waitFor();
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({
    path: `${out}/mobile-account-security.png`,
    fullPage: true,
  });
  await page
    .getByLabel('Bisheriges Passwort', { exact: true })
    .fill('wrong-password');
  await page
    .getByLabel('Neues Passwort', { exact: true })
    .fill('next-demo-password-02');
  await page
    .getByLabel('Neues Passwort wiederholen', { exact: true })
    .fill('next-demo-password-02');
  await page
    .getByRole('button', { name: 'Passwort sicher ändern', exact: true })
    .click();
  await page
    .getByRole('alert')
    .filter({ hasText: 'Passwort stimmt nicht' })
    .waitFor();
  await page
    .getByLabel('Bisheriges Passwort', { exact: true })
    .fill('demo-only-password-2');
  await page
    .getByRole('button', { name: 'Passwort sicher ändern', exact: true })
    .click();
  await page.getByRole('button', { name: 'Anmelden', exact: true }).waitFor();
  await page
    .getByRole('button', { name: 'Passwort vergessen?', exact: true })
    .click();
  await page
    .getByText(
      'Der Mailversand ist noch nicht eingerichtet. Bitte wende dich für einen neuen Zugang an den Administrator.',
      { exact: true },
    )
    .waitFor();
  await page
    .getByRole('button', { name: 'Zur Anmeldung', exact: true })
    .click();
  const startId = store.addUser(
    'Demo Start',
    'member',
    'groupD',
    'start-only-password-example',
  );
  store.db
    .prepare('UPDATE users SET must_change_password=1 WHERE id=?')
    .run(startId);
  await page.getByLabel('Benutzername', { exact: true }).fill('Demo Start');
  await page
    .getByLabel('Passwort', { exact: true })
    .fill('start-only-password-example');
  await page.getByRole('button', { name: 'Anmelden', exact: true }).click();
  await page
    .getByRole('heading', {
      name: 'Persönliches Passwort festlegen',
      exact: true,
    })
    .waitFor();
  await expect(page.getByRole('navigation', { name: 'Bereiche' })).toHaveCount(
    0,
  );
  await page
    .getByLabel('Bisheriges Passwort', { exact: true })
    .fill('start-only-password-example');
  await page
    .getByLabel('Neues Passwort', { exact: true })
    .fill('personal-demo-password-example');
  await page
    .getByLabel('Neues Passwort wiederholen', { exact: true })
    .fill('personal-demo-password-example');
  await page
    .getByRole('button', { name: 'Passwort sicher ändern', exact: true })
    .click();
  await page.getByRole('button', { name: 'Anmelden', exact: true }).waitFor();
  assert.equal(
    store.db
      .prepare('SELECT must_change_password FROM users WHERE id=?')
      .get(startId)?.must_change_password,
    0,
  );
  assert.deepEqual(errors, []);
  console.log(
    'Browserfluss bestanden: Anmeldung, Upload, Zuordnung, Matching, Jahresprüfung; 390px/1280px.',
  );
} finally {
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: `${out}/last-state.png`, fullPage: true });
  await browser.close();
  await new Promise<void>(r => server.close(() => r()));
  store.db.close();
  rmSync(directory, { recursive: true, force: true });
}
