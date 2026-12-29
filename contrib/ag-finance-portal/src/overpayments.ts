import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';

import { normalize, sameTransaction } from './domain.ts';
import type { Assignment, Fields, Transaction, User } from './domain.ts';
import type { Document } from './store.ts';
export type OverpaymentRefund = {
  id: string;
  transactionId: string;
  sourceTransactionId: string;
  sourceYear: number;
  amountCents: number;
  date: string;
  payee: string;
  sourceDate: string;
  sourceAmountCents: number;
  sourcePayee: string;
  documents: string[];
  reason: string;
  owner: string;
  version: number;
};
export function overpaymentRegister(c: {
  db: DatabaseSync;
  atomic: <T>(work: () => T) => T;
  audit: (
    actor: string,
    action: string,
    entity: string,
    detail: unknown,
  ) => void;
  transactions: () => Transaction[];
  documents: () => Document[];
  links: () => { document: string; transactionId: string; amount: number }[];
  incomeUsed: (id: string) => boolean;
  isFee: (tx: Transaction) => boolean;
}) {
  const key = (id: string) => `overpayment-refund:${id}`;
  const list = () =>
    c.db
      .prepare(
        "SELECT value FROM status WHERE key LIKE 'overpayment-refund:%' ORDER BY key",
      )
      .all()
      .map(row => JSON.parse(String(row.value)) as OverpaymentRefund);
  function sources() {
    const docs = c.documents(),
      links = c.links(),
      refunds = list();
    return c
      .transactions()
      .filter(t => t.amountCents < 0 && !c.isFee(t))
      .flatMap(t => {
        const paid = links.filter(l => l.transactionId === t.id),
          used = paid.reduce((s, l) => s + l.amount, 0);
        const remaining =
          -t.amountCents -
          used -
          refunds
            .filter(r => r.sourceTransactionId === t.id)
            .reduce((s, r) => s + r.amountCents, 0);
        const ids = [...new Set(paid.map(l => l.document))];
        if (
          !ids.length ||
          remaining <= 0 ||
          ids.some(id => {
            const d = docs.find(doc => doc.id === id);
            return (
              !d?.assignment ||
              links
                .filter(l => l.document === id)
                .reduce((s, l) => s + l.amount, 0) !== d.fields.amountCents
            );
          })
        ) {
          return [];
        }
        return [
          {
            transaction: t,
            remainingCents: remaining,
            documents: ids.map(id => ({
              id,
              version: docs.find(d => d.id === id)!.version,
            })),
          },
        ];
      });
  }
  function record(
    actor: User,
    input: {
      transactionId: string;
      expected: Transaction;
      sourceTransactionId: string;
      expectedSource: Transaction;
      documents: { id: string; version: number }[];
      reason: string;
    },
  ) {
    if (actor.role !== 'admin') throw new Error('Adminrechte erforderlich');
    return c.atomic(() => {
      const tx = c.transactions().find(t => t.id === input.transactionId),
        source = sources().find(
          s => s.transaction.id === input.sourceTransactionId,
        );
      if (
        !tx ||
        !sameTransaction(tx, input.expected) ||
        !source ||
        !sameTransaction(source.transaction, input.expectedSource) ||
        JSON.stringify(source.documents) !== JSON.stringify(input.documents)
      ) {
        throw new Error('Konflikt: Überzahlung und Belege neu laden');
      }
      if (
        tx.amountCents <= 0 ||
        tx.amountCents > source.remainingCents ||
        c.incomeUsed(tx.id) ||
        list().some(r => r.transactionId === tx.id)
      ) {
        throw new Error(
          'Rückzahlung: Freien Zahlungseingang und tatsächliche Überzahlung prüfen',
        );
      }
      if (
        typeof input.reason !== 'string' ||
        input.reason.trim().length < 5 ||
        input.reason.length > 700
      ) {
        throw new Error('Rückzahlung: Zahlungsgrund angeben');
      }
      const r: OverpaymentRefund = {
        id: randomUUID(),
        transactionId: tx.id,
        sourceTransactionId: source.transaction.id,
        sourceYear: Number(source.transaction.date.slice(0, 4)),
        amountCents: tx.amountCents,
        date: tx.date,
        payee: tx.payee || '',
        sourceDate: source.transaction.date,
        sourcePayee: source.transaction.payee || '',
        sourceAmountCents: source.transaction.amountCents,
        documents: source.documents.map(d => d.id),
        reason: input.reason.trim(),
        owner: actor.id,
        version: 1,
      };
      c.db
        .prepare('INSERT INTO status(key,value) VALUES(?,?)')
        .run(key(tx.id), JSON.stringify(r));
      c.audit(actor.id, 'overpayment.refund', tx.id, r);
      return r;
    });
  }
  function remove(
    actor: User,
    input: {
      transactionId: string;
      id: string;
      version: number;
      expected: Transaction;
    },
  ) {
    if (actor.role !== 'admin') throw new Error('Adminrechte erforderlich');
    return c.atomic(() => {
      const r = list().find(r => r.transactionId === input.transactionId);
      if (
        !r ||
        r.id !== input.id ||
        r.version !== input.version ||
        !sameTransaction(
          c.transactions().find(t => t.id === input.transactionId),
          input.expected,
        )
      ) {
        throw new Error('Konflikt: Rückzahlung neu laden');
      }
      c.db.prepare('DELETE FROM status WHERE key=?').run(key(r.transactionId));
      c.audit(actor.id, 'overpayment.refund.remove', r.transactionId, r);
    });
  }
  function protectDocument(
    id: string,
    fields?: Fields,
    assignment?: Assignment | null,
  ) {
    if (!list().some(r => r.documents.includes(id))) return;
    const old = c.documents().find(d => d.id === id);
    if (
      !old ||
      !fields ||
      !assignment ||
      fields.amountCents !== old.fields.amountCents ||
      JSON.stringify(assignment) !== JSON.stringify(old.assignment)
    ) {
      throw new Error('Überzahlung: Zuerst zugehörige Rückzahlung aufheben');
    }
  }
  function protectPayment(id: string) {
    if (list().some(r => r.sourceTransactionId === id)) {
      throw new Error('Überzahlung: Zuerst zugehörige Rückzahlung aufheben');
    }
  }
  function protect(tx: Transaction) {
    for (const r of list()) {
      if (
        r.transactionId === tx.id &&
        (r.amountCents !== tx.amountCents ||
          r.date !== tx.date ||
          normalize(r.payee) !== normalize(tx.payee))
      ) {
        throw new Error(
          'Überzahlung: Rückzahlung darf nicht still verändert werden',
        );
      }
      if (
        r.sourceTransactionId === tx.id &&
        (r.sourceAmountCents !== tx.amountCents ||
          r.sourceDate !== tx.date ||
          normalize(r.sourcePayee) !== normalize(tx.payee))
      ) {
        throw new Error(
          'Überzahlung: Ursprüngliche Auszahlung darf nicht still verändert werden',
        );
      }
    }
  }
  function move(previousId: string, nextId: string) {
    const next = c.transactions().find(t => t.id === nextId);
    if (!next) return;
    for (const r of list()) {
      if (
        r.transactionId !== previousId &&
        r.sourceTransactionId !== previousId
      ) {
        continue;
      }
      const incoming = r.transactionId === previousId;
      if (
        next.amountCents !== (incoming ? r.amountCents : r.sourceAmountCents) ||
        next.date !== (incoming ? r.date : r.sourceDate) ||
        normalize(next.payee) !==
          normalize(incoming ? r.payee : r.sourcePayee) ||
        (incoming &&
          (c.incomeUsed(nextId) ||
            list().some(v => v.transactionId === nextId)))
      ) {
        throw new Error(
          'Konflikt: Überzahlungsrückzahlung bei Importzusammenführung prüfen',
        );
      }
      const updated = {
        ...r,
        transactionId: incoming ? nextId : r.transactionId,
        sourceTransactionId: incoming ? r.sourceTransactionId : nextId,
        version: r.version + 1,
      };
      c.db.prepare('DELETE FROM status WHERE key=?').run(key(r.transactionId));
      c.db
        .prepare('INSERT INTO status(key,value) VALUES(?,?)')
        .run(key(updated.transactionId), JSON.stringify(updated));
      c.audit('import', 'overpayment.refund.move', nextId, { previousId });
    }
  }
  return {
    list,
    sources,
    record,
    remove,
    protectDocument,
    protectPayment,
    protect,
    move,
  };
}
