import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { Transaction } from '../src/domain.ts';
import {
  newestTransactionsFirst,
  paymentTimestamp,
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
void test('newest booking days come first, then latest explicit payment timestamp; unknown times remain stable and imports are untouched', () => {
  const rows = [
    transaction('z-early', 'DATUM 24.11.2026, 08.00 UHR'),
    transaction('b-unknown'),
    transaction('a-late', 'DATUM 24.11.2026, 22.22 UHR'),
    transaction('c-next-payment-day', 'DATUM 25.11.2026, 07.00 UHR'),
    transaction('a-next-booking-day', '', '2026-11-26'),
  ];
  const original = JSON.stringify(rows);
  assert.deepEqual(
    [...rows].sort(newestTransactionsFirst).map(row => row.id),
    [
      'a-next-booking-day',
      'c-next-payment-day',
      'a-late',
      'z-early',
      'b-unknown',
    ],
  );
  assert.equal(JSON.stringify(rows), original);
  assert.deepEqual(
    [transaction('a'), transaction('z')]
      .sort(newestTransactionsFirst)
      .map(row => row.id),
    ['z', 'a'],
  );
});
