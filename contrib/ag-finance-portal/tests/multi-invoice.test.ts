import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { candidates, validateFields } from '../src/domain.ts';
import { invoiceFields } from '../src/extraction.ts';
import { annualReport, reportHTML } from '../src/reporting.ts';
import { createStore } from '../src/store.ts';
import { processOne } from '../src/workers.ts';

const first =
  'Verkauft von Beispiel Handel Ltd.\nRechnungsdatum 29.11.2026\nRechnungsnummer TEST-BAG\nZahlbetrag 15,29 EUR\nGesamtpreis 15,29 EUR';
const continuation = 'Rechnung\nRechnungsnummer TEST-BAG\nSeite 2 von 2';
const second =
  'Verkauft von Zweiter Anbieter GmbH\nRechnungsdatum 29.11.2026\nRechnungsnummer TEST-MIC\nZahlbetrag 15,95 EUR\nGesamtpreis 15,95 EUR';
const text = `${first}\f${continuation}\f${second}\f`;
void test('combined PDFs preserve two invoices and sum exact cents while continuation pages count once', () => {
  const fields = validateFields(invoiceFields(text));
  assert.equal(fields.amountCents, 3124);
  assert.equal(fields.invoice, undefined);
  assert.equal(fields.payee, undefined);
  assert.equal(fields.invoiceItems?.length, 2);
  assert.deepEqual(
    fields.invoiceItems?.map(item => [
      item.invoice,
      item.amountCents,
      item.pages,
    ]),
    [
      ['TEST-BAG', 1529, [1, 2]],
      ['TEST-MIC', 1595, [3]],
    ],
  );
  assert.equal(invoiceFields(`${first}\f${first}`).amountCents, 1529);
  assert.equal(
    invoiceFields(
      `${first}\f${second.replace('15,95', '15,29').replace('15,95', '15,29')}`,
    ).amountCents,
    3058,
  );
  const sameNumber = invoiceFields(
    `${first}\f${second.replace('TEST-MIC', 'TEST-BAG')}`,
  );
  assert.equal(sameNumber.invoiceItems?.length, 2);
  assert.equal(sameNumber.amountCents, 3124);
});
void test('multiple invoice validation rejects false totals, overlapping pages and incomplete totals; matching uses both suppliers/references', () => {
  const fields = invoiceFields(text);
  assert.throws(
    () => validateFields({ ...fields, amountCents: 1595 }),
    /Gesamtsumme/,
  );
  assert.throws(
    () =>
      validateFields({
        ...fields,
        invoiceItems: fields.invoiceItems!.map(item => ({
          ...item,
          pages: [1],
        })),
      }),
    /Seite/,
  );
  const incomplete = invoiceFields(
    `${first}\fVerkauft von Zweiter Anbieter GmbH\nRechnungsnummer TEST-MIC`,
  );
  assert.equal(incomplete.amountCents, undefined);
  assert.equal(incomplete.invoiceItems?.length, 2);
  assert.doesNotThrow(() => validateFields(incomplete));
  assert.throws(
    () => validateFields({ ...incomplete, amountCents: 1529 }),
    /Erst alle/,
  );
  assert.throws(
    () => invoiceFields(`${first}\nRechnungsnummer OTHER\f${second}`),
    /derselben Seite/,
  );
  const match = candidates(fields, [
    {
      id: 'combined',
      date: '2026-11-30',
      payee: 'Zweiter Anbieter GmbH',
      notes: 'TEST-MIC',
      amountCents: -3124,
    },
  ]);
  assert.equal(match.suggestedId, 'combined');
  assert.deepEqual(
    candidates(incomplete, [
      { id: 'partial', date: '2026-11-30', amountCents: -1529 },
    ]).ranked,
    [],
  );
});
void test('worker, reservation, bank link, duplicates and annual report preserve every invoice without double charging', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'ag-multi-invoice-'));
  const config = JSON.parse(readFileSync('config.example.json', 'utf8'));
  const store = createStore(join(directory, 'db.sqlite'), config);
  try {
    store.addUser(
      'Example',
      'admin',
      'groupD',
      'example-multi-invoice-password',
    );
    const actor = store.users()[0];
    const blob = Buffer.from('%PDF-1.4 synthetic combined invoices');
    const upload = store.upload(actor, 'combined.pdf', blob);
    await processOne(store, async () => text);
    const doc = store.get(upload.id);
    assert.equal(doc.fields.amountCents, 3124);
    assert.equal(store.upload(actor, 'renamed.pdf', blob).duplicate, true);
    const category = config.costTags.find(
      (tag: { selectable?: boolean; eligible?: boolean }) =>
        tag.selectable !== false && tag.eligible !== false,
    ).tag;
    store.update(actor, [
      {
        id: doc.id,
        version: doc.version,
        assignment: {
          responsible: actor.id,
          fund: 'groupD',
          costTag: category,
          kind: 'group',
          eligible: true,
          budgetYear: 2026,
        },
      },
    ]);
    assert.equal(
      store.accounts(2026).accounts.find(row => row.key === 'groupD')
        ?.reservedCents,
      3124,
    );
    const assigned = store.get(doc.id);
    assert.throws(
      () =>
        store.update(actor, [
          {
            id: doc.id,
            version: assigned.version,
            fields: { amountCents: 3124 },
          },
        ]),
      /nicht verloren/,
    );
    store.importTransactions('simulation', [
      {
        id: 'first-payment',
        date: '2026-11-30',
        amountCents: -1529,
        payee: 'Example repayment',
      },
      {
        id: 'second-payment',
        date: '2026-11-30',
        amountCents: -1595,
        payee: 'Second supplier',
      },
    ]);
    store.link(actor, doc.id, assigned.version, [
      { transactionId: 'first-payment', amount: 1529 },
      { transactionId: 'second-payment', amount: 1595 },
    ]);
    const account = store
      .accounts(2026)
      .accounts.find(row => row.key === 'groupD')!;
    assert.equal(account.spentCents, 3124);
    assert.equal(account.reservedCents, 0);
    assert.equal(store.blob(doc.id).equals(blob), true);
    const report = annualReport(store, config, 2026);
    assert.equal(report.documents[0].fields.invoiceItems?.length, 2);
    const html = reportHTML(report);
    assert(html.includes('TEST-BAG') && html.includes('TEST-MIC'));
    assert(html.includes('15,29') && html.includes('15,95'));
  } finally {
    store.db.close();
    rmSync(directory, { recursive: true, force: true });
  }
});
