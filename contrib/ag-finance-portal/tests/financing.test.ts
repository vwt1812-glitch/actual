import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import {
  grantMonths,
  grantSchedule,
  isBankFee,
  validateConfig,
} from '../src/domain.ts';
import type { Config, Transaction } from '../src/domain.ts';
import { createStore } from '../src/store.ts';

const config = JSON.parse(
  readFileSync(new URL('../config.example.json', import.meta.url), 'utf8'),
) as Config;
function fixture() {
  const directory = mkdtempSync(join(tmpdir(), 'ag-financing-'));
  const store = createStore(join(directory, 'portal.sqlite'), config, {
    now: () => new Date('2026-12-03T12:00:00Z'),
  });
  store.addUser('Admin', 'admin', 'agGeneral', 'test-admin-password-2026');
  const admin = store.users()[0];
  return {
    store,
    admin,
    close() {
      store.db.close();
      rmSync(directory, { recursive: true, force: true });
    },
  };
}
void test('May–November 2026 has seven monthly allocations, independent of payment date', () => {
  const f = fixture();
  try {
    const planned = f.store.financing().periods[0];
    assert.equal(planned.expectedCents, 3757600);
    assert.deepEqual(
      planned.funds.map(fund => fund.periodCents),
      [1400000, 700000, 700000, 700000, 257600],
    );
    assert.equal(planned.receivedCents, 0);
    const payment: Transaction = {
      id: 'grant',
      date: '2026-12-01',
      amountCents: 3757600,
      payee: 'Stadt Beispiel',
    };
    f.store.importTransactions('test', [payment]);
    f.store.setFinancialRule(f.admin, payment.id, payment, 0, {
      period: planned.key,
    });
    assert.equal(f.store.financing().periods[0].remainingCents, 0);
    assert.equal(f.store.transactions().length, 1);
    assert.equal(f.store.report(2026)[0].transaction.amountCents, 3757600);
    assert.equal(
      f.store
        .fundExpenses(2026)
        .reduce((sum, fund) => sum + fund.spentCents, 0),
      0,
    );
    assert.throws(
      () =>
        f.store.importTransactions('test', [
          { ...payment, amountCents: 536800 },
        ]),
      /bestätigtem Zuschuss/,
    );
  } finally {
    f.close();
  }
});
void test('December funding is a separate monthly allocation and cannot reuse the May–November payment', () => {
  const f = fixture();
  try {
    const [mayNovember, december] = f.store.financing().periods;
    assert.equal(december.expectedCents, 536800);
    assert.deepEqual(
      december.funds.map(fund => fund.periodCents),
      [200000, 100000, 100000, 100000, 36800],
    );
    const payments: Transaction[] = [
      { id: 'may-november', date: '2026-11-15', amountCents: 3757600 },
      { id: 'december', date: '2026-11-28', amountCents: 536800 },
    ];
    f.store.importTransactions('test', payments);
    f.store.setFinancialRule(
      f.admin,
      payments[0].id,
      payments[0],
      f.store.financing().version,
      { period: mayNovember.key },
    );
    assert.throws(
      () =>
        f.store.setFinancialRule(
          f.admin,
          payments[0].id,
          payments[0],
          f.store.financing().version,
          { period: december.key },
        ),
      /überschreitet/,
    );
    f.store.setFinancialRule(
      f.admin,
      payments[1].id,
      payments[1],
      f.store.financing().version,
      { period: december.key },
    );
    const periods = f.store.financing().periods;
    assert.deepEqual(
      periods.slice(0, 2).map(period => period.remainingCents),
      [0, 0],
    );
    assert.deepEqual(
      periods.slice(0, 2).map(period => period.transactionIds),
      [['may-november'], ['december']],
    );
    assert.equal(f.store.transactions().length, 2);
  } finally {
    f.close();
  }
});
void test('recurring monthly grants follow Berlin month boundaries and preserve the December key', () => {
  const december = grantSchedule(config, new Date('2026-12-31T22:59:59Z'));
  assert.deepEqual(
    december.map(period => period.key),
    ['city-2026-may-nov', 'city-2026-dec', 'recurring:2027-01'],
  );
  const january = grantSchedule(config, new Date('2026-12-31T23:00:00Z'));
  assert.equal(january.length, 4);
  assert.equal(january.at(-1)?.from, '2027-02');
  assert.deepEqual(january[2], {
    key: 'recurring:2027-01',
    from: '2027-01',
    through: '2027-01',
  });
  const april = grantSchedule(config, new Date('2027-03-31T22:00:00Z'));
  assert.equal(april.at(-1)?.from, '2027-05');
  assert.equal(new Set(april.map(period => period.from)).size, april.length);
  assert.throws(
    () => validateConfig({ ...config, grantRecurringFrom: '2026-11' }),
    /überschneiden/,
  );
  assert.throws(
    () => validateConfig({ ...config, grantRecurringFrom: '2026-13' }),
    /Finanzierungszeitraum/,
  );
});
void test('new months appear without a restart or fabricated income and confirmed monthly payments persist', () => {
  const directory = mkdtempSync(join(tmpdir(), 'ag-recurring-grants-'));
  const filename = join(directory, 'portal.sqlite');
  let now = new Date('2026-12-29T12:00:00Z');
  const store = createStore(filename, config, { now: () => now });
  try {
    store.addUser(
      'Admin',
      'admin',
      'agGeneral',
      'test-recurring-password-2026',
    );
    const admin = store.users()[0];
    assert.equal(store.financing().periods.length, 3);
    const january = store.financing().periods[2];
    assert.equal(january.isUpcoming, true);
    assert.equal(january.expectedCents, 536800);
    assert.equal(january.receivedCents, 0);
    assert.equal(store.transactions().length, 0);
    const payment: Transaction = {
      id: 'january',
      date: '2026-12-28',
      amountCents: 536800,
    };
    store.importTransactions('test', [payment]);
    store.setFinancialRule(
      admin,
      payment.id,
      payment,
      store.financing().version,
      { period: january.key },
    );
    assert.equal(store.report(2026)[0].transaction.date, '2026-12-28');
    assert.deepEqual(store.report(2027), []);
    now = new Date('2027-01-05T12:00:00Z');
    assert.equal(store.financing().periods[2].isUpcoming, false);
    assert.equal(store.financing().periods[3].isUpcoming, true);
    now = new Date('2027-02-01T12:00:00Z');
    const periods = store.financing().periods;
    assert.equal(periods.length, 5);
    assert.equal(periods[2].remainingCents, 0);
    assert.deepEqual(periods[2].transactionIds, ['january']);
    assert.equal(periods[3].expectedCents, 536800);
    assert.equal(periods[3].receivedCents, 0);
    assert.equal(store.transactions().length, 1);
    assert.equal(store.report(2026).length, 1);
  } finally {
    store.db.close();
  }
  const reopened = createStore(filename, config, { now: () => now });
  try {
    assert.equal(reopened.financing().periods[2].remainingCents, 0);
    assert.equal(reopened.financing().periods[3].receivedCents, 0);
  } finally {
    reopened.db.close();
    rmSync(directory, { recursive: true, force: true });
  }
});
void test('grant assignment rejects stale views, excess funding and non-admin writes', () => {
  const f = fixture();
  try {
    const payments: Transaction[] = [
      {
        id: 'partial',
        date: '2026-11-02',
        amountCents: 536800,
        payee: 'Stadt',
      },
      { id: 'full', date: '2026-11-03', amountCents: 3757600, payee: 'Stadt' },
    ];
    f.store.importTransactions('test', payments);
    const rule = { period: config.grantPeriods![0].key };
    assert.throws(
      () =>
        f.store.setFinancialRule(
          { ...f.admin, role: 'member' },
          payments[0].id,
          payments[0],
          0,
          rule,
        ),
      /Admin/,
    );
    f.store.setFinancialRule(f.admin, payments[0].id, payments[0], 0, rule);
    assert.throws(
      () =>
        f.store.setFinancialRule(f.admin, payments[1].id, payments[1], 0, rule),
      /Konflikt/,
    );
    assert.throws(
      () =>
        f.store.setFinancialRule(
          f.admin,
          payments[1].id,
          payments[1],
          f.store.financing().version,
          rule,
        ),
      /überschreitet/,
    );
    f.store.setFinancialRule(
      f.admin,
      payments[0].id,
      payments[0],
      f.store.financing().version,
      { period: null },
    );
    f.store.setFinancialRule(
      f.admin,
      payments[1].id,
      payments[1],
      f.store.financing().version,
      rule,
    );
    assert.equal(f.store.financing().periods[0].remainingCents, 0);
  } finally {
    f.close();
  }
});
void test('bank fees charge only actual AG General spending without inventing months or eligibility', () => {
  const f = fixture();
  try {
    const fees: Transaction[] = [
      {
        id: 'fee-may',
        date: '2026-05-31',
        amountCents: -1190,
        payee: 'Sparkasse',
        notes: 'Entgeltabrechnung Mai',
      },
      {
        id: 'fee-june',
        date: '2026-06-30',
        amountCents: -1290,
        payee: 'Sparkasse',
        notes: 'Kontoführungsgebühr Juni',
      },
    ];
    f.store.importTransactions('test', fees);
    f.store.importTransactions('test', fees);
    assert.equal(f.store.financing().fees.length, 2);
    assert.equal(
      f.store.fundExpenses(2026).find(fund => fund.key === 'agGeneral')
        ?.spentCents,
      2480,
    );
    assert.equal(
      f.store.fundExpenses(2026).find(fund => fund.key === 'groupA')
        ?.spentCents,
      0,
    );
    assert.deepEqual(f.store.fundingCheck(2026), {
      outgoingCents: 2480,
      eligibleAssignedCents: 0,
      ineligibleAssignedCents: 0,
      needsReviewCents: 2480,
    });
    assert.equal(f.store.report(2026)[0].missingReceipt, true);
    assert.equal(f.store.report(2026)[0].missingAssignment, false);
    f.store.setFinancialRule(
      f.admin,
      fees[1].id,
      fees[1],
      f.store.financing().version,
      { bankFee: false },
    );
    assert.equal(
      f.store.fundExpenses(2026).find(fund => fund.key === 'agGeneral')
        ?.spentCents,
      1190,
    );
  } finally {
    f.close();
  }
});
void test('a linked receipt neither double-counts bank fees nor charges a member group', () => {
  const f = fixture();
  try {
    const fee: Transaction = {
      id: 'fee',
      date: '2026-06-30',
      amountCents: -1190,
      notes: 'Kontoentgelt',
    };
    f.store.importTransactions('test', [fee]);
    const doc = f.store.upload(
      f.admin,
      'bank.pdf',
      Buffer.from('%PDF-1.4\n test bank fee'),
    );
    f.store.update(f.admin, [
      {
        id: doc.id,
        version: 1,
        fields: { amountCents: 1190 },
        assignment: {
          responsible: f.admin.id,
          fund: 'groupA',
          kind: 'group',
          costTag: 'software',
          eligible: true,
        },
      },
    ]);
    f.store.link(f.admin, doc.id, f.store.get(doc.id).version, [
      { transactionId: fee.id, amount: 1190 },
    ]);
    assert.equal(
      f.store.fundExpenses(2026).find(fund => fund.key === 'agGeneral')
        ?.spentCents,
      1190,
    );
    assert.equal(
      f.store.fundExpenses(2026).find(fund => fund.key === 'groupA')
        ?.spentCents,
      0,
    );
    assert.equal(f.store.fundingCheck(2026).needsReviewCents, 1190);
    assert.equal(f.store.report(2026)[0].missingReceipt, false);
  } finally {
    f.close();
  }
});
void test('financial rules survive replacement of local file-import IDs by Actual IDs', () => {
  const f = fixture();
  try {
    const payment: Transaction = {
      id: 'bank-file:grant',
      importedId: 'csv:simulated-grant',
      date: '2026-11-15',
      amountCents: 3757600,
    };
    f.store.importTransactions('test', [payment]);
    f.store.setFinancialRule(f.admin, payment.id, payment, 0, {
      period: config.grantPeriods![0].key,
    });
    f.store.importTransactions('actual-read', [
      { ...payment, id: 'real-actual-id' },
    ]);
    assert.deepEqual(f.store.financing().periods[0].transactionIds, [
      'real-actual-id',
    ]);
    assert.equal(f.store.financing().periods[0].remainingCents, 0);
  } finally {
    f.close();
  }
});
void test('configuration rejects overlapping periods and test connections; fee detection excludes unrelated fees and credits', () => {
  assert.deepEqual(grantMonths('2026-11', '2027-01'), [
    '2026-11',
    '2026-12',
    '2027-01',
  ]);
  assert.throws(
    () =>
      validateConfig({
        ...config,
        grantPeriods: [
          ...config.grantPeriods!,
          { key: 'overlap', from: '2026-11', through: '2026-12' },
        ],
      }),
    /überschneiden/,
  );
  assert.throws(
    () =>
      validateConfig({
        ...config,
        testMode: true,
        actual: {} as Config['actual'],
      }),
    /keine Actual/,
  );
  assert.equal(
    isBankFee({
      id: 'x',
      date: '2026-12-01',
      amountCents: -100,
      payee: 'Shop',
      notes: 'Versandgebühr',
    }),
    false,
  );
  assert.equal(
    isBankFee({
      id: 'x',
      date: '2026-12-01',
      amountCents: 100,
      notes: 'Erstattung Kontoführungsgebühr',
    }),
    false,
  );
});
