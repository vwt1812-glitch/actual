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
function validDay(value: string | undefined, bookingDay: string) {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value > bookingDay) {
    return undefined;
  }
  const parsed = new Date(`${value}T12:00:00Z`);
  return Number.isFinite(parsed.getTime()) &&
    parsed.toISOString().slice(0, 10) === value
    ? value
    : undefined;
}
export function sortTransactionsNewestFirst(
  rows: Transaction[],
): Transaction[] {
  const decorated = rows.map((row, index) => {
    const time = paymentTimestamp(row);
    const day =
      time?.slice(0, 10) || validDay(row.valueDate, row.date) || row.date;
    return { row, index, time, day, group: `${row.date}/${day}` };
  });
  const completeTimes = new Map<string, boolean>();
  for (const entry of decorated) {
    completeTimes.set(
      entry.group,
      (completeTimes.get(entry.group) ?? true) && !!entry.time,
    );
  }
  return decorated
    .sort((a, b) => {
      const date =
        b.row.date.localeCompare(a.row.date) || b.day.localeCompare(a.day);
      if (date) return date;
      if (completeTimes.get(a.group)) {
        const time = b.time!.localeCompare(a.time!);
        if (time) return time;
      }
      const aRank = a.row.statementOrder;
      const bRank = b.row.statementOrder;
      if (Number.isSafeInteger(aRank) && Number.isSafeInteger(bRank)) {
        return aRank! - bRank! || a.index - b.index;
      }
      if (Number.isSafeInteger(aRank)) return -1;
      if (Number.isSafeInteger(bRank)) return 1;
      // Unknown clocks retain source order, rather than a random hash-ID order.
      return a.index - b.index;
    })
    .map(entry => entry.row);
}
