import type { Transaction } from './domain.ts';

// Sparkasse's DATUM ... UHR is a payment timestamp, not a bank booking time.
// Derive display order from existing notes without changing stored rows or import keys.
export function paymentTimestamp(
  transaction: Pick<Transaction, 'date' | 'notes'>,
): string | undefined {
  const matches = [
    ...(transaction.notes || '').matchAll(
      /\bDATUM\s*(\d{1,2})\.(\d{1,2})\.(\d{4})[\s,]+(\d{1,2})[.:](\d{2})(?:[.:](\d{2}))?\s*UHR\b/gi,
    ),
  ];
  const timestamps = new Set<string>();
  for (const match of matches) {
    const date = `${match[3]}-${match[2].padStart(2, '0')}-${match[1].padStart(2, '0')}`;
    const time = `${match[4].padStart(2, '0')}:${match[5]}:${match[6] || '00'}`;
    if (
      !/^([01]\d|2[0-3]):[0-5]\d:[0-5]\d$/.test(time) ||
      date > transaction.date ||
      !Number.isFinite(Date.parse(`${date}T12:00:00Z`)) ||
      new Date(`${date}T12:00:00Z`).toISOString().slice(0, 10) !== date
    ) {
      return undefined;
    }
    timestamps.add(`${date}T${time}`);
  }
  return timestamps.size === 1 ? [...timestamps][0] : undefined;
}
export function newestTransactionsFirst(a: Transaction, b: Transaction) {
  const day = b.date.localeCompare(a.date);
  if (day) return day;
  const aTime = paymentTimestamp(a);
  const bTime = paymentTimestamp(b);
  if (aTime && bTime) {
    return bTime.localeCompare(aTime) || b.id.localeCompare(a.id);
  }
  if (aTime) return -1;
  if (bTime) return 1;
  return b.id.localeCompare(a.id);
}
