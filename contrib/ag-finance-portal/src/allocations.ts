import { splitShared } from './domain.ts';
import type { Config } from './domain.ts';
import { digest } from './store.ts';
import type { Store } from './store.ts';
export type ActualTransaction = {
  id: string;
  amount: number;
  date: string;
  notes?: string | null;
  category?: string | null;
  subtransactions?: {
    id?: string;
    amount: number;
    category?: string | null;
    notes?: string | null;
  }[];
};
export type AllocationPlan = {
  transactionId: string;
  amount: number;
  date: string;
  expectedHash: string;
  notes: string;
  allocations: { category: string; amount: number; notes: string }[];
};
export function transactionHash(transaction: ActualTransaction) {
  return digest(
    JSON.stringify({
      amount: transaction.amount,
      date: transaction.date,
      notes: transaction.notes || '',
      category: transaction.category || null,
      subtransactions: transaction.subtransactions || [],
    }),
  );
}
export function allocationPlan(
  store: Store,
  config: Config,
  transaction: ActualTransaction,
): AllocationPlan {
  const links = store.links().filter(l => l.transactionId === transaction.id);
  if (
    transaction.id.startsWith('csv:') ||
    transaction.id.startsWith('bank-file:') ||
    transaction.amount >= 0 ||
    links.reduce((s, l) => s + l.amount, 0) !== -transaction.amount
  ) {
    throw new Error('Umsatz ist noch nicht vollständig mit Belegen gedeckt');
  }
  const docs = links.map(l => ({
    doc: store.get(l.document),
    amount: l.amount,
  }));
  if (docs.some(d => !d.doc.assignment)) throw new Error('Zuordnung fehlt');
  const fee = store
    .financing()
    .fees.find(row => row.transaction.id === transaction.id)?.allocation;
  if (
    fee &&
    docs.some(
      ({ doc }) =>
        doc.assignment?.fund !== fee.fund ||
        doc.assignment.costTag !== fee.costTag ||
        doc.assignment.kind !== 'general',
    )
  ) {
    throw new Error(
      'Zuordnung: Bankgebühr benötigt AG Allgemein und die konfigurierte Gebührenkategorie; Belegzuordnung zuerst korrigieren',
    );
  }
  const tags = new Set(docs.map(d => d.doc.assignment?.costTag));
  if (tags.size !== 1) {
    throw new Error(
      'Zuordnung enthält mehrere Kostenarten: in Actual manuell splitten',
    );
  }
  const tag = [...tags][0];
  if (!tag) throw new Error('Zuordnung fehlt');
  const oldTags = [
    ...(transaction.notes || '').matchAll(/#([\p{L}\p{N}_-]+)/gu),
  ].map(m => m[1]);
  if (oldTags.some(t => config.costTags.some(c => c.tag === t) && t !== tag)) {
    throw new Error('Zuordnung widerspricht vorhandenem Positivlisten-Tag');
  }
  const notes =
    `${transaction.notes || ''}${oldTags.includes(tag) ? '' : ` #${tag}`}`.trim();
  const byFund: Record<string, number> = {};
  for (const { doc, amount } of docs) {
    const assignment = doc.assignment;
    if (!assignment) throw new Error('Zuordnung fehlt');
    const shares =
      assignment.kind === 'shared'
        ? splitShared(amount, config.sharedWeights)
        : { [assignment.fund]: amount };
    for (const [key, share] of Object.entries(shares)) {
      byFund[key] = (byFund[key] || 0) + share;
    }
  }
  const allocations = Object.entries(byFund)
    .filter(([, amount]) => amount > 0)
    .map(([key, amount]) => {
      const category = config.funds.find(f => f.key === key)?.categoryId;
      if (!category) {
        throw new Error('Zuordnung benötigt private Actual-Kategorie-IDs');
      }
      return { category, amount: -amount, notes: `#${tag}` };
    });
  // Never replace existing hand-maintained splits.
  if (transaction.subtransactions?.length) {
    throw new Error('Umsatz hat bereits Splits: in Actual manuell prüfen');
  }
  return {
    transactionId: transaction.id,
    amount: transaction.amount,
    date: transaction.date,
    expectedHash: transactionHash(transaction),
    notes,
    allocations,
  };
}
