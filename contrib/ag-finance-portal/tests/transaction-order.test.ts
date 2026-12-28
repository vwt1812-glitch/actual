import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { Transaction } from '../src/domain.ts';
import {
  paymentTimestamp,
  sortTransactionsNewestFirst,
} from '../src/transaction-order.ts';

const transaction = (
  id: string,
  notes = '',
  date = '2026-11-25',
): Transaction => ({ id, notes, date, amountCents: -100 });
void test('Sparkasse payment timestamps accept dots, colons, seconds and line breaks without confusing booking dates', () => {
  assert.equal(
    paymentTimestamp(transaction('a', 'Karte DATUM 24.11.2026, 22.22 UHR')),
    '2026-11-24T22:22:00',
  );
  assert.equal(
    paymentTimestamp(transaction('b', 'DATUM\n25.11.2026, 9:05:17 Uhr')),
    '2026-11-25T09:05:17',
  );
  for (const notes of [
    'Rechnung 24.11.2026 um 22:22',
    'DATUM 31.11.2026, 12.30 UHR',
    'DATUM 24.11.2026, 24.00 UHR',
    'DATUM 24.11.2026, 12.60 UHR',
    'DATUM 26.11.2026, 12.30 UHR',
    'DATUM 24.11.2026, 12.30 UHR DATUM 24.11.2026, 16.30 UHR',
  ]) {
    assert.equal(paymentTimestamp(transaction('unknown', notes)), undefined);
  }
});
void test('booking days and payment days come first; missing clocks preserve source order and imports stay untouched', () => {
  const rows = [
    transaction('z-early', 'DATUM 24.11.2026, 08.00 UHR'),
    transaction('b-unknown'),
    transaction('a-late', 'DATUM 24.11.2026, 22.22 UHR'),
    transaction('c-next-payment-day', 'DATUM 25.11.2026, 07.00 UHR'),
    transaction('a-next-booking-day', '', '2026-11-26'),
  ];
  const original = JSON.stringify(rows);
  assert.deepEqual(
    sortTransactionsNewestFirst(rows).map(row => row.id),
    [
      'a-next-booking-day',
      'b-unknown',
      'c-next-payment-day',
      'a-late',
      'z-early',
    ],
  );
  assert.equal(JSON.stringify(rows), original);
  assert.deepEqual(
    sortTransactionsNewestFirst([transaction('a'), transaction('z')]).map(
      row => row.id,
    ),
    ['a', 'z'],
  );
});

void test('instant payments without a clock do not fall behind older card dates and statement order replaces hash IDs', () => {
  const rows = [
    {
      ...transaction('z-old-card', 'DATUM 19.12.2026, 23.00 UHR', '2026-12-21'),
      statementOrder: 2,
    },
    { ...transaction('z-earlier'), date: '2026-12-21', statementOrder: 1 },
    { ...transaction('a-instant'), date: '2026-12-21', statementOrder: 0 },
  ];
  const original = JSON.stringify(rows);
  assert.deepEqual(
    sortTransactionsNewestFirst(rows).map(row => row.id),
    ['a-instant', 'z-earlier', 'z-old-card'],
  );
  assert.equal(JSON.stringify(rows), original);
});

void test('value dates distinguish older reserved debits on a common booking day without manufacturing clock times', () => {
  const rows = [
    {
      ...transaction('z-reserved', '', '2026-12-28'),
      valueDate: '2026-12-24',
      statementOrder: 0,
    },
    {
      ...transaction('a-new', '', '2026-12-28'),
      valueDate: '2026-12-28',
      statementOrder: 1,
    },
    {
      ...transaction('b-invalid', '', '2026-12-28'),
      valueDate: '2026-02-31',
      statementOrder: 2,
    },
    {
      ...transaction('c-future', '', '2026-12-28'),
      valueDate: '2026-12-29',
      statementOrder: 3,
    },
  ];
  assert.deepEqual(
    sortTransactionsNewestFirst(rows).map(row => row.id),
    ['a-new', 'b-invalid', 'c-future', 'z-reserved'],
  );
  assert(rows.every(row => paymentTimestamp(row) === undefined));
});

void test('a mixed-clock group has a total order independent of input permutations when the bank provides positions', () => {
  const rows = [
    { ...transaction('one', 'DATUM 25.11.2026, 08.00 UHR'), statementOrder: 0 },
    { ...transaction('two'), statementOrder: 1 },
    {
      ...transaction('three', 'DATUM 25.11.2026, 22.00 UHR'),
      statementOrder: 2,
    },
  ];
  for (const input of [
    rows,
    [rows[1], rows[2], rows[0]],
    [...rows].reverse(),
  ]) {
    assert.deepEqual(
      sortTransactionsNewestFirst(input).map(row => row.id),
      ['one', 'two', 'three'],
    );
  }
});
