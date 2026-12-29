import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { extractFields, validateFields } from '../src/domain.ts';
import type { Config, Transaction } from '../src/domain.ts';
import { annualReport, publicBudget, reportHTML } from '../src/reporting.ts';
import { createStore } from '../src/store.ts';
const config = JSON.parse(
  readFileSync(new URL('../config.example.json', import.meta.url), 'utf8'),
) as Config;
config.publicSummary = {
  fund: 'groupD',
  origin: 'https://public.example.invalid',
};
function fixture(shared = false) {
  const dir = mkdtempSync(join(tmpdir(), 'ag-deposits-'));
  const file = join(dir, 'db.sqlite');
  const store = createStore(file, config);
  store.addUser(
    'Admin',
    'admin',
    'agGeneral',
    'synthetic-deposit-admin-password',
  );
  store.addUser(
    'Member',
    'member',
    'groupD',
    'synthetic-deposit-member-password',
  );
  store.addUser(
    'Other',
    'member',
    'groupA',
    'synthetic-deposit-other-password',
  );
  store.addUser(
    'Calendar',
    'calendar',
    'groupD',
    'synthetic-deposit-calendar-password',
  );
  const [admin, member, other, calendar] = [
    'Admin',
    'Member',
    'Other',
    'Calendar',
  ].map(name => store.users().find(u => u.name === name)!);
  const payment: Transaction = {
    id: 'expense',
    date: '2026-12-10',
    payee: 'Example store',
    amountCents: -2000,
  };
  const income: Transaction = {
    id: 'refund',
    date: '2026-12-20',
    payee: 'Example member',
    amountCents: 500,
  };
  store.importTransactions('synthetic', [payment, income]);
  const id = store.upload(
    member,
    'example.pdf',
    Buffer.from('%PDF-1.4\nsynthetic deposit'),
    {
      kind: shared ? 'shared' : 'group',
      fund: 'groupD',
      responsible: member.id,
      costTag: 'software',
      eligible: true,
      budgetYear: 2026,
    },
  ).id;
  store.finishJob(id, '', {
    amountCents: 2000,
    depositCents: 500,
    date: '2026-12-10',
  });
  const link = () =>
    store.link(member, id, store.get(id).version, [
      { transactionId: payment.id, amount: 2000 },
    ]);
  const input = () => ({
    transactionId: income.id,
    expected: { ...income, statementOrder: 7 },
    items: [
      { documentId: id, version: store.get(id).version, amountCents: 500 },
    ],
  });
  return {
    store,
    file,
    dir,
    admin,
    member,
    other,
    calendar,
    payment,
    income,
    id,
    link,
    input,
    close() {
      store.db.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}
void test('receipt parsing distinguishes payable totals from cash, extracts complete deposit rows and rejects incomplete deposits', () => {
  const fields = extractFields(
    'SUMME 20,00 EUR\nPfandartikel 8 * 0,25 2,00 A\nPfandartikel 12 * 0,25 3,00 A\nEuro EUR 50,00\nRückgeld 30,00\nDatum: 10.11.26',
  );
  assert.equal(fields.amountCents, 2000);
  assert.equal(fields.depositCents, 500);
  assert.equal(fields.date, '2026-11-10');
  assert.equal(
    extractFields(
      'Summe 20,00 EUR\nPfandartikel 8 * 0,25 2,00\nPfandartikel 12 * 0,25 ???',
    ).depositCents,
    undefined,
  );
  assert.equal(
    extractFields('Gesamtbetrag 20,00 EUR\nPfand 5,00\nPfandrückgabe -2,00')
      .depositCents,
    500,
  );
  assert.equal(
    extractFields('Euro EUR 50,00\nRückgeld 30,00').amountCents,
    undefined,
  );
  assert.equal(
    extractFields(
      'Steuer % Brutto Netto Steuer\nA 19,00% 12,48 10,49 1,99\nEuro EUR 15,00\nRückgeld 2,52',
    ).amountCents,
    1248,
  );
  assert.equal(
    extractFields('Rechnungsdatum 04/11/2026\nGesamtbetrag 10,00').date,
    '2026-11-04',
  );
  assert.throws(
    () => validateFields({ amountCents: 100, depositCents: 101 }),
    /Pfand/,
  );
  assert.throws(() => validateFields({ depositCents: 10 }), /Pfand/);
});
void test('actual bank income refunds deposit once and preserves the original gross invoice, matching and bank balance', () => {
  const f = fixture();
  try {
    assert.throws(
      () => f.store.recordDepositRefund(f.member, f.input()),
      /vollständig/,
    );
    f.link();
    const original = JSON.stringify(f.store.get(f.id)),
      transactions = JSON.stringify(f.store.transactions()),
      bank = JSON.stringify(f.store.bankAccount());
    const r = f.store.recordDepositRefund(f.member, f.input());
    assert.equal(r.amountCents, 500);
    const account = f.store.accounts(2026).accounts[3];
    assert.equal(account.spentCents, 1500);
    assert.equal(account.depositRefundedCents, 500);
    assert.equal(account.categories.software, 1500);
    assert.equal(account.entries[0].type, 'deposit-refund');
    assert.equal(f.store.depositClaims()[0].outstandingCents, 0);
    assert.equal(f.store.accounts(2026).unassignedIncomeCents, 0);
    assert.equal(f.store.fundExpenses(2026)[3].spentCents, 1500);
    assert.equal(f.store.fundingCheck(2026).outgoingCents, 1500);
    assert.equal(f.store.fundingCheck(2026).eligibleAssignedCents, 1500);
    assert.equal(publicBudget(f.store, config, 2026).spentCents, 1500);
    assert.match(
      reportHTML(annualReport(f.store, config, 2026)),
      /Pfandrückzahlungen/,
    );
    assert.equal(JSON.stringify(f.store.get(f.id)), original);
    assert.equal(JSON.stringify(f.store.transactions()), transactions);
    assert.equal(JSON.stringify(f.store.bankAccount()), bank);
    assert.equal(f.store.links().length, 1);
    assert.throws(
      () => f.store.recordDepositRefund(f.member, f.input()),
      /Freien/,
    );
    f.store.removeDepositRefund(f.member, {
      transactionId: f.income.id,
      id: r.id,
      version: r.version,
      expected: f.income,
    });
    assert.equal(f.store.accounts(2026).accounts[3].spentCents, 2000);
    assert.equal(f.store.depositClaims()[0].outstandingCents, 500);
  } finally {
    f.close();
  }
});
void test('refunds in the following year belong to the original budget and do not create new annual money', () => {
  const f = fixture();
  try {
    f.link();
    const incoming = { ...f.income, date: '2027-01-03' };
    f.store.importTransactions('synthetic', [incoming]);
    f.store.recordDepositRefund(f.member, { ...f.input(), expected: incoming });
    assert.equal(f.store.accounts(2026).accounts[3].spentCents, 1500);
    assert.equal(f.store.accounts(2027).accounts[3].availableCents, 0);
    assert.equal(f.store.accounts(2027).unassignedIncomeCents, 0);
    assert.equal(annualReport(f.store, config, 2027).depositRefunds.length, 1);
    assert.equal(annualReport(f.store, config, 2027).files.length, 1);
  } finally {
    f.close();
  }
});
void test('shared refunds restore the original 2:1:1:1 portions and partial refunds never exceed remaining deposit', () => {
  const f = fixture(true);
  try {
    f.link();
    const first = { ...f.income, amountCents: 300 };
    f.store.importTransactions('synthetic', [first]);
    f.store.recordDepositRefund(f.member, {
      ...f.input(),
      expected: first,
      items: [
        {
          documentId: f.id,
          version: f.store.get(f.id).version,
          amountCents: 300,
        },
      ],
    });
    assert.deepEqual(
      f.store.accounts(2026).accounts.map(a => a.depositRefundedCents),
      [120, 60, 60, 60, 0],
    );
    const next = { ...f.income, id: 'second', amountCents: 201 };
    f.store.importTransactions('synthetic', [next]);
    assert.throws(
      () =>
        f.store.recordDepositRefund(f.member, {
          transactionId: next.id,
          expected: next,
          items: [
            {
              documentId: f.id,
              version: f.store.get(f.id).version,
              amountCents: 201,
            },
          ],
        }),
      /offenen/,
    );
    const final = { ...next, amountCents: 200 };
    f.store.importTransactions('synthetic', [final]);
    f.store.recordDepositRefund(f.member, {
      transactionId: final.id,
      expected: final,
      items: [
        {
          documentId: f.id,
          version: f.store.get(f.id).version,
          amountCents: 200,
        },
      ],
    });
    assert.deepEqual(
      f.store.accounts(2026).accounts.map(a => a.depositRefundedCents),
      [200, 100, 100, 100, 0],
    );
    assert.equal(f.store.depositClaims()[0].outstandingCents, 0);
  } finally {
    f.close();
  }
});
void test('roles, source versions, grant double-use, deletion and import changes are protected on the server', () => {
  const f = fixture();
  try {
    f.link();
    assert.throws(
      () => f.store.recordDepositRefund(f.calendar, f.input()),
      /Finanzrechte/,
    );
    assert.throws(
      () => f.store.recordDepositRefund(f.other, f.input()),
      /eigene/,
    );
    assert.throws(
      () =>
        f.store.recordDepositRefund(f.member, {
          ...f.input(),
          items: [{ documentId: f.id, version: 0, amountCents: 500 }],
        }),
      /Konflikt/,
    );
    const r = f.store.recordDepositRefund(f.admin, f.input());
    assert.throws(
      () =>
        f.store.correctDocuments(f.member, 'delete', [
          { id: f.id, version: f.store.get(f.id).version },
        ]),
      /Pfand/,
    );
    assert.throws(
      () =>
        f.store.update(f.member, [
          {
            id: f.id,
            version: f.store.get(f.id).version,
            fields: { ...f.store.get(f.id).fields, depositCents: 400 },
          },
        ]),
      /Pfand/,
    );
    assert.throws(
      () =>
        f.store.importTransactions('synthetic', [
          { ...f.payment, date: '2027-01-01' },
        ]),
      /Pfand/,
    );
    assert.throws(
      () =>
        f.store.importTransactions('synthetic', [
          { ...f.income, amountCents: 501 },
        ]),
      /Pfand/,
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
      /Pfand/,
    );
    const otherConnection = createStore(f.file, config);
    try {
      assert.throws(
        () => otherConnection.recordDepositRefund(f.admin, f.input()),
        /Freien/,
      );
    } finally {
      otherConnection.db.close();
    }
    assert.throws(
      () =>
        f.store.removeDepositRefund(f.member, {
          transactionId: f.income.id,
          id: r.id,
          version: r.version,
          expected: f.income,
        }),
      /eigene/,
    );
  } finally {
    f.close();
  }
});
