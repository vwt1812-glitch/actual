import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { extractFields } from '../src/domain.ts';
import type { Config } from '../src/domain.ts';
import { annualReport, reportHTML } from '../src/reporting.ts';
import { createStore } from '../src/store.ts';
const config = JSON.parse(
  readFileSync(new URL('../config.example.json', import.meta.url), 'utf8'),
) as Config;
void test('a bare Brutto heading wins over Nettogesamtbetrag on a multi-page supplier invoice', () => {
  assert.equal(
    extractFields(
      'Rechnung: EXAMPLE\nPage: 6/6\nPreise: Netto 71.420,17 EUR / 1000 ST 71,42 EUR\nSumme Position EUR 195,46 EUR\nNettogesamtbetrag EUR 195,46 EUR\nAusgangssteuer 19,00 % 37,14 EUR\nBrutto EUR 232,60 EUR',
    ).amountCents,
    23260,
  );
  assert.equal(
    extractFields(
      'Nettogesamtbetrag EUR 195,46 EUR\nAusgangssteuer 19,00 % 37,14 EUR',
    ).amountCents,
    undefined,
  );
});
function fixture() {
  const dir = mkdtempSync(join(tmpdir(), 'ag-overpaid-'));
  const store = createStore(join(dir, 'db.sqlite'), config);
  store.addUser(
    'Admin',
    'admin',
    'agGeneral',
    'synthetic-overpayment-admin-password',
  );
  store.addUser(
    'Member',
    'member',
    'groupC',
    'synthetic-overpayment-member-password',
  );
  const admin = store.users().find(u => u.role === 'admin')!,
    member = store.users().find(u => u.role === 'member')!;
  const outgoing = {
      id: 'expense',
      date: '2026-11-10',
      payee: 'Example recipient',
      amountCents: -23262,
    },
    income = {
      id: 'return',
      date: '2026-12-29',
      payee: 'Example recipient',
      amountCents: 2,
    };
  store.importTransactions('synthetic', [outgoing, income]);
  const id = store.upload(
    member,
    'example.pdf',
    Buffer.from('%PDF-1.4\nsynthetic'),
    {
      kind: 'group',
      fund: 'groupC',
      responsible: member.id,
      costTag: 'software',
      eligible: true,
      budgetYear: 2026,
    },
  ).id;
  store.finishJob(id, '', { amountCents: 23260, date: '2026-11-06' });
  store.link(member, id, store.get(id).version, [
    { transactionId: outgoing.id, amount: 23260 },
  ]);
  const input = () => ({
    transactionId: income.id,
    expected: income,
    sourceTransactionId: outgoing.id,
    expectedSource: outgoing,
    documents: store.overpaymentSources()[0].documents,
    reason: 'Example overpayment returned',
  });
  return {
    store,
    admin,
    member,
    outgoing,
    income,
    id,
    input,
    close() {
      store.db.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}
void test('the payable total after a discount wins over higher article prices and weak currency-only guesses are suppressed', () => {
  assert.equal(
    extractFields(
      'GESAMT 86,00\nZwischensumme Preis 86,00\nGesamtrabatt 17,20\nGesamtpreis 68,80',
    ).amountCents,
    6880,
  );
  assert.equal(
    extractFields(
      'Preis EUR 86,00\nGESAMTRABATT\nEUR 17,20\nGESAMTPREIS\n\n\n\nEUR 68,80',
    ).amountCents,
    undefined,
  );
  assert.equal(
    extractFields('Grand total EUR 68.80\nAmount due EUR 0.00').amountCents,
    6880,
  );
});
void test('two returned cents settle only the overpayment, without reducing the correct invoice or charging its group twice', () => {
  const f = fixture();
  try {
    const before = JSON.stringify(f.store.get(f.id)),
      tx = JSON.stringify(f.store.transactions()),
      bank = JSON.stringify(f.store.bankAccount());
    assert(f.store.snapshot().missing.includes(f.outgoing.id));
    const available = f.store.accounts(2026).annualAvailableCents;
    const r = f.store.recordOverpaymentRefund(f.admin, f.input());
    assert.equal(r.amountCents, 2);
    assert.equal(f.store.accounts(2026).accounts[2].spentCents, 23260);
    assert.equal(f.store.accounts(2026).annualAvailableCents, available + 2);
    assert.equal(f.store.accounts(2026).reconciliation[0].complete, true);
    assert.equal(f.store.accounts(2026).unassignedIncomeCents, 0);
    assert(!f.store.snapshot().missing.includes(f.outgoing.id));
    assert.equal(
      f.store.report(2026).find(row => row.transaction.id === f.outgoing.id)!
        .missingReceipt,
      false,
    );
    assert.equal(f.store.fundingCheck(2026).outgoingCents, 23260);
    assert.equal(f.store.fundingCheck(2026).needsReviewCents, 0);
    assert.match(
      reportHTML(annualReport(f.store, config, 2026)),
      /Ueberzahlungen/,
    );
    assert.equal(JSON.stringify(f.store.get(f.id)), before);
    assert.equal(JSON.stringify(f.store.transactions()), tx);
    assert.equal(JSON.stringify(f.store.bankAccount()), bank);
    assert.equal(f.store.links().length, 1);
    f.store.removeOverpaymentRefund(f.admin, {
      transactionId: f.income.id,
      id: r.id,
      version: r.version,
      expected: f.income,
    });
    assert(f.store.snapshot().missing.includes(f.outgoing.id));
  } finally {
    f.close();
  }
});
void test('overpayment corrections require admin rights, reject stale evidence and lock conflicting source changes and income reuse', () => {
  const f = fixture();
  try {
    const input = f.input();
    assert.throws(
      () => f.store.recordOverpaymentRefund(f.member, input),
      /Adminrechte/,
    );
    assert.throws(
      () =>
        f.store.recordOverpaymentRefund(f.admin, {
          ...input,
          documents: [{ id: f.id, version: 0 }],
        }),
      /Konflikt/,
    );
    f.store.recordOverpaymentRefund(f.admin, input);
    assert.throws(
      () => f.store.recordOverpaymentRefund(f.admin, input),
      /Konflikt|Freien|Freien|Rückzahlung/,
    );
    assert.throws(
      () =>
        f.store.correctDocuments(f.admin, 'reset', [
          { id: f.id, version: f.store.get(f.id).version },
        ]),
      /Überzahlung/,
    );
    assert.throws(
      () =>
        f.store.update(f.admin, [
          {
            id: f.id,
            version: f.store.get(f.id).version,
            fields: { amountCents: 23262, date: '2026-11-06' },
          },
        ]),
      /Überzahlung/,
    );
    assert.throws(
      () =>
        f.store.importTransactions('synthetic', [
          { ...f.income, amountCents: 3 },
        ]),
      /Überzahlung/,
    );
    assert.throws(
      () =>
        f.store.setFinancialRule(
          f.admin,
          f.income.id,
          f.income,
          f.store.financing().version,
          { period: 'city-2026-dec' },
        ),
      /Überzahlungs/,
    );
  } finally {
    f.close();
  }
});
