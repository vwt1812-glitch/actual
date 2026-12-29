import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import type { Config, Transaction } from '../src/domain.ts';
import { virtualLedger } from '../src/ledger.ts';
import { annualReport, reportHTML } from '../src/reporting.ts';
import { createStore } from '../src/store.ts';

const config = JSON.parse(
  readFileSync(new URL('../config.example.json', import.meta.url), 'utf8'),
) as Config;
function fixture() {
  const dir = mkdtempSync(join(tmpdir(), 'ag-pending-'));
  const store = createStore(join(dir, 'db.sqlite'), config);
  store.addUser('Admin', 'admin', 'agGeneral', 'synthetic-password-admin');
  store.addUser('Member', 'member', 'groupB', 'synthetic-password-member');
  store.addUser('Other', 'member', 'groupD', 'synthetic-password-other');
  store.addUser(
    'Calendar',
    'calendar',
    'groupB',
    'synthetic-password-calendar',
  );
  const [admin, member, other, calendar] = [
    'Admin',
    'Member',
    'Other',
    'Calendar',
  ].map(name => store.users().find(u => u.name === name)!);
  const tx: Transaction = {
    id: 'synthetic-payment',
    date: '2026-12-10',
    payee: 'Example recipient',
    amountCents: -12345,
  };
  store.importTransactions('synthetic', [tx]);
  const input = {
    transactionId: tx.id,
    expected: { ...tx, statementOrder: 3 },
    fund: 'groupB',
    responsible: member.id,
    reason: 'Rechnung wird später nachgereicht',
  };
  function doc(amount: number, fund = 'groupB') {
    const owner = fund === 'groupD' ? other : member;
    const id = store.upload(
      owner,
      `example-${amount}.pdf`,
      Buffer.from(`%PDF-1.4\nsynthetic-${amount}-${fund}`),
      {
        kind: 'group',
        fund,
        responsible: owner.id,
        costTag: 'software',
        eligible: true,
        budgetYear: 2026,
      },
    ).id;
    store.finishJob(id, '', { amountCents: amount, date: tx.date });
    return { id, version: store.get(id).version };
  }
  return {
    store,
    admin,
    member,
    other,
    calendar,
    tx,
    input,
    doc,
    close() {
      store.db.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}
void test('admin pending allocation debits a group once but keeps missing evidence and category visible', () => {
  const f = fixture();
  try {
    const original = JSON.stringify(f.store.transactions());
    f.store.assignPendingExpense(f.admin, f.input);
    const ledger = f.store.accounts(2026);
    assert.equal(ledger.accounts[1].spentCents, 12345);
    assert.equal(ledger.accounts[1].eligibleSpentCents, 0);
    assert.equal(ledger.accounts[1].reviewSpentCents, 12345);
    assert.equal(ledger.accounts[1].reservedCents, 0);
    assert.equal(ledger.unassignedOutgoingCents, 0);
    assert.equal(ledger.reconciliation[0].complete, false);
    assert.equal(f.store.snapshot().missing.includes(f.tx.id), true);
    assert.equal(f.store.report(2026)[0].missingReceipt, true);
    assert.equal(f.store.accounts(2027).accounts[1].spentCents, 0);
    assert.match(
      reportHTML(annualReport(f.store, config, 2026)),
      /Beleg folgt/,
    );
    assert.equal(f.store.fundExpenses(2026)[1].spentCents, 12345);
    assert.equal(f.store.fundingCheck(2026).needsReviewCents, 12345);
    assert.throws(
      () => f.store.assignPendingExpense(f.admin, f.input),
      /bereits/,
    );
    assert.equal(JSON.stringify(f.store.transactions()), original);
    assert.equal(f.store.documents().length, 0);
  } finally {
    f.close();
  }
});
void test('server restrictions reject members, calendar users, other fund responsibility, stale data and insufficient AG funds', () => {
  const f = fixture();
  try {
    for (const actor of [f.member, f.other, f.calendar]) {
      assert.throws(
        () => f.store.assignPendingExpense(actor, f.input),
        /Adminrechte/,
      );
    }
    assert.throws(
      () =>
        f.store.assignPendingExpense(f.admin, {
          ...f.input,
          responsible: f.other.id,
        }),
      /Verantwortliche/,
    );
    assert.throws(
      () =>
        f.store.assignPendingExpense(f.admin, {
          ...f.input,
          expected: { ...f.tx, amountCents: -1 },
        }),
      /Konflikt/,
    );
    assert.throws(
      () =>
        f.store.assignPendingExpense(f.admin, {
          ...f.input,
          fund: 'agGeneral',
        }),
      /Guthaben/,
    );
    assert.equal(f.store.directExpenses().length, 0);
  } finally {
    f.close();
  }
});
void test('later combined receipts replace pending allocations atomically with no second budget charge', () => {
  const f = fixture();
  try {
    f.store.assignPendingExpense(f.admin, f.input);
    const a = f.doc(10000),
      b = f.doc(2345);
    assert.throws(
      () =>
        f.store.link(f.member, a.id, a.version, [
          { transactionId: f.tx.id, amount: 10000 },
        ]),
      /gemeinsam/,
    );
    assert.throws(
      () =>
        f.store.linkBatch(f.member, f.tx.id, f.input.expected, [
          a,
          { ...b, version: 0 },
        ]),
      /Konflikt/,
    );
    assert.equal(f.store.links().length, 0);
    assert.equal(f.store.directExpenses().length, 1);
    f.store.linkBatch(f.member, f.tx.id, f.input.expected, [a, b]);
    assert.equal(f.store.directExpenses().length, 0);
    assert.equal(f.store.accounts(2026).accounts[1].spentCents, 12345);
    assert.equal(f.store.accounts(2026).accounts[1].reservedCents, 0);
    assert.equal(f.store.fundExpenses(2026)[1].spentCents, 12345);
    assert.equal(f.store.report(2026)[0].missingReceipt, false);
    assert(
      f.store
        .auditLog()
        .some(row => row.action === 'expense.pending.fulfilled'),
    );
    assert.throws(
      () => f.store.assignPendingExpense(f.admin, f.input),
      /bereits/,
    );
  } finally {
    f.close();
  }
});
void test('a wrong receipt budget cannot replace pending allocation and removal is admin-only and version checked', () => {
  const f = fixture();
  try {
    const saved = f.store.assignPendingExpense(f.admin, f.input);
    const doc = f.doc(12345, 'groupD');
    assert.throws(
      () => f.store.linkBatch(f.admin, f.tx.id, f.tx, [doc]),
      /Budget/,
    );
    assert.equal(f.store.directExpenses().length, 1);
    const removal = {
      id: saved.id,
      transactionId: f.tx.id,
      version: saved.version,
      expected: f.input.expected,
    };
    assert.throws(
      () => f.store.removeDirectExpense(f.member, removal),
      /eigene/,
    );
    assert.throws(
      () => f.store.removeDirectExpense(f.admin, { ...removal, version: 9 }),
      /Konflikt/,
    );
    f.store.removeDirectExpense(f.admin, removal);
    assert.equal(f.store.directExpenses().length, 0);
    assert.equal(f.store.transactions().length, 1);
  } finally {
    f.close();
  }
});
void test('annual available excludes advance grants and unassigned spending without altering the bank balance', () => {
  const input = {
    documents: [],
    links: [],
    fees: [],
    repayments: [],
    transactions: [
      { id: 'advance', date: '2026-12-28', amountCents: 536800 },
      { id: 'cost', date: '2026-12-15', amountCents: -10000 },
    ],
    periods: [
      { months: ['2026-12'], receivedCents: 536800 },
      {
        months: ['2027-01'],
        receivedCents: 536800,
        transactionIds: ['advance'],
      },
    ],
  };
  const ledger = virtualLedger(config, input, 2026);
  assert.equal(ledger.annualAvailableCents, 526800);
  assert.equal(ledger.futureGrantCents, 536800);
  assert.equal(
    ledger.accounts.reduce((sum, a) => sum + a.creditedCents, 0),
    536800,
  );
  assert.equal(ledger.importedBankNetCents, 526800);
  assert.equal(virtualLedger(config, input, 2027).futureGrantCents, 0);
});
