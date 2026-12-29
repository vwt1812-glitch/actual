import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';

import { cents, normalize, sameTransaction, splitShared } from './domain.ts';
import type {
  Assignment,
  Config,
  Fields,
  Transaction,
  User,
} from './domain.ts';
import type { Document } from './store.ts';

export type DepositPortion = {
  year: number;
  fund: string;
  costTag: string;
  amountCents: number;
};
export type DepositRefund = {
  id: string;
  transactionId: string;
  owner: string;
  version: number;
  date: string;
  payee: string;
  amountCents: number;
  parts: {
    documentId: string;
    amountCents: number;
    portions: DepositPortion[];
  }[];
};
export function depositRegister(
  context: {
    db: DatabaseSync;
    atomic: <T>(work: () => T) => T;
    audit: (
      actor: string,
      action: string,
      entity: string,
      detail: unknown,
    ) => void;
    documents: () => Document[];
    transactions: () => Transaction[];
    links: () => { document: string; transactionId: string; amount: number }[];
    isFee: (transaction: Transaction) => boolean;
    incomeUsed: (id: string) => boolean;
  },
  config: Config,
) {
  const { db, atomic, audit } = context;
  const key = (id: string) => `deposit-refund:${id}`;
  function list(): DepositRefund[] {
    return db
      .prepare(
        "SELECT value FROM status WHERE key LIKE 'deposit-refund:%' ORDER BY key",
      )
      .all()
      .map(row => JSON.parse(String(row.value)) as DepositRefund);
  }
  const portionKey = (p: DepositPortion) => `${p.year}:${p.fund}:${p.costTag}`;
  function claims() {
    const docs = context.documents(),
      transactions = context.transactions(),
      links = context.links(),
      refunds = list();
    return docs
      .filter(d => (d.fields.depositCents || 0) > 0)
      .map(doc => {
        const paid = links.filter(l => l.document === doc.id);
        const ready =
          !!doc.assignment &&
          doc.state !== 'budget-blocked' &&
          paid.length > 0 &&
          paid.reduce((sum, l) => sum + l.amount, 0) ===
            doc.fields.amountCents &&
          paid.every(l => {
            const tx = transactions.find(t => t.id === l.transactionId);
            return (
              tx &&
              tx.amountCents < 0 &&
              !context.isFee(tx) &&
              !db
                .prepare('SELECT 1 FROM repayments WHERE transaction_id=?')
                .get(tx.id)
            );
          });
        const portions: DepositPortion[] = [];
        if (ready) {
          const byPayment = splitShared(
            doc.fields.depositCents!,
            paid.map((l, i) => [String(i), l.amount]),
          );
          const weights: [string, number][] =
            doc.assignment!.kind === 'shared'
              ? config.sharedWeights
              : [
                  [
                    doc.assignment!.kind === 'general'
                      ? config.funds[4].key
                      : doc.assignment!.fund,
                    1,
                  ],
                ];
          paid.forEach((l, i) => {
            const year = Number(
              transactions
                .find(t => t.id === l.transactionId)!
                .date.slice(0, 4),
            );
            for (const [fund, amountCents] of Object.entries(
              splitShared(byPayment[String(i)], weights),
            )) {
              if (!amountCents) continue;
              const prior = portions.find(
                p => p.year === year && p.fund === fund,
              );
              if (prior) {
                prior.amountCents += amountCents;
              } else {
                portions.push({
                  year,
                  fund,
                  costTag: doc.assignment!.costTag,
                  amountCents,
                });
              }
            }
          });
        }
        const returned = refunds
          .flatMap(r => r.parts)
          .filter(p => p.documentId === doc.id);
        const refundedCents = returned.reduce(
          (sum, p) => sum + p.amountCents,
          0,
        );
        const remainingPortions = portions.map(p => ({
          ...p,
          amountCents:
            p.amountCents -
            returned
              .flatMap(r => r.portions)
              .filter(r => portionKey(r) === portionKey(p))
              .reduce((sum, r) => sum + r.amountCents, 0),
        }));
        return {
          documentId: doc.id,
          owner: doc.owner,
          name: doc.name,
          version: doc.version,
          date: doc.fields.date || '',
          payee: doc.fields.payee || '',
          invoiceAmountCents: doc.fields.amountCents || 0,
          responsible: doc.assignment?.responsible || doc.owner,
          depositCents: doc.fields.depositCents!,
          refundedCents,
          outstandingCents: doc.fields.depositCents! - refundedCents,
          ready,
          remainingPortions,
        };
      });
  }
  function record(
    actor: User,
    input: {
      transactionId: string;
      expected: Transaction;
      items: { documentId: string; version: number; amountCents: number }[];
    },
  ) {
    if (!['admin', 'member'].includes(actor.role)) {
      throw new Error('Finanzrechte erforderlich');
    }
    return atomic(() => {
      const tx = context.transactions().find(t => t.id === input.transactionId);
      if (!tx || !sameTransaction(tx, input.expected)) {
        throw new Error('Konflikt: Zahlungseingang neu laden');
      }
      if (
        context.incomeUsed(tx.id) ||
        tx.amountCents <= 0 ||
        list().some(r => r.transactionId === tx.id) ||
        db
          .prepare('SELECT 1 FROM grant_payments WHERE transaction_id=?')
          .get(tx.id)
      ) {
        throw new Error(
          'Zuordnung: Freien Zahlungseingang wählen; Zuschüsse sind gesperrt',
        );
      }
      if (
        !Array.isArray(input.items) ||
        !input.items.length ||
        input.items.length > 100 ||
        new Set(input.items.map(i => i.documentId)).size !==
          input.items.length ||
        input.items.reduce((sum, i) => sum + cents(i.amountCents), 0) !==
          tx.amountCents
      ) {
        throw new Error(
          'Pfand: Summe der Rückzahlungen muss dem Zahlungseingang entsprechen',
        );
      }
      const all = claims();
      const parts = input.items.map(item => {
        const claim = all.find(c => c.documentId === item.documentId);
        if (!claim || claim.version !== item.version) {
          throw new Error('Konflikt: Pfandbeleg neu laden');
        }
        if (claim.owner !== actor.id && actor.role !== 'admin') {
          throw new Error('Nur eigene Pfandbelege zuordnen');
        }
        if (
          !claim.ready ||
          item.amountCents <= 0 ||
          item.amountCents > claim.outstandingCents
        ) {
          throw new Error(
            'Pfand: Beleg vollständig verknüpfen und offenen Betrag prüfen',
          );
        }
        const capacities = claim.remainingPortions.filter(
          p => p.amountCents > 0,
        );
        if (
          capacities.reduce((sum, p) => sum + p.amountCents, 0) !==
          claim.outstandingCents
        ) {
          throw new Error('Konflikt: Pfandaufteilung prüfen');
        }
        const shares = splitShared(
          item.amountCents,
          capacities.map((p, i) => [String(i), p.amountCents]),
        );
        return {
          documentId: claim.documentId,
          amountCents: item.amountCents,
          portions: capacities
            .map((p, i) => ({ ...p, amountCents: shares[String(i)] }))
            .filter(p => p.amountCents > 0),
        };
      });
      const record: DepositRefund = {
        id: randomUUID(),
        transactionId: tx.id,
        owner: actor.id,
        version: 1,
        date: tx.date,
        payee: tx.payee || '',
        amountCents: tx.amountCents,
        parts,
      };
      db.prepare('INSERT INTO status(key,value) VALUES(?,?)').run(
        key(tx.id),
        JSON.stringify(record),
      );
      audit(actor.id, 'deposit.refund', tx.id, record);
      return record;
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
    if (!['admin', 'member'].includes(actor.role)) {
      throw new Error('Finanzrechte erforderlich');
    }
    return atomic(() => {
      const record = list().find(r => r.transactionId === input.transactionId);
      if (
        !record ||
        record.id !== input.id ||
        record.version !== input.version ||
        !sameTransaction(
          context.transactions().find(t => t.id === input.transactionId),
          input.expected,
        )
      ) {
        throw new Error('Konflikt: Pfandrückzahlung neu laden');
      }
      if (record.owner !== actor.id && actor.role !== 'admin') {
        throw new Error('Nur eigene Pfandrückzahlungen aufheben');
      }
      db.prepare('DELETE FROM status WHERE key=?').run(
        key(record.transactionId),
      );
      audit(actor.id, 'deposit.refund.remove', record.transactionId, record);
    });
  }
  function protectDocument(
    id: string,
    fields?: Fields,
    assignment?: Assignment | null,
  ) {
    if (!list().some(r => r.parts.some(p => p.documentId === id))) return;
    const doc = context.documents().find(d => d.id === id);
    if (
      !doc ||
      !fields ||
      !assignment ||
      fields.depositCents !== doc.fields.depositCents ||
      fields.amountCents !== doc.fields.amountCents ||
      JSON.stringify(assignment) !== JSON.stringify(doc.assignment)
    ) {
      throw new Error('Pfand: Zuerst zugehörige Pfandrückzahlungen aufheben');
    }
  }
  function protect(tx: Transaction) {
    const record = list().find(r => r.transactionId === tx.id);
    if (
      record &&
      (record.amountCents !== tx.amountCents ||
        record.date !== tx.date ||
        normalize(record.payee) !== normalize(tx.payee))
    ) {
      throw new Error(
        'Konflikt: Umsatzänderung widerspricht einer Pfandrückzahlung',
      );
    }
    const referenced = new Set(
      list().flatMap(r => r.parts.map(p => p.documentId)),
    );
    if (
      context
        .links()
        .some(l => l.transactionId === tx.id && referenced.has(l.document))
    ) {
      const old = context.transactions().find(t => t.id === tx.id);
      if (
        old &&
        (old.amountCents !== tx.amountCents ||
          old.date !== tx.date ||
          normalize(old.payee) !== normalize(tx.payee))
      ) {
        throw new Error(
          'Pfand: Ursprüngliche Auszahlung mit Rückzahlungen darf nicht verändert werden',
        );
      }
    }
  }
  function protectPayment(id: string) {
    const referenced = new Set(
      list().flatMap(r => r.parts.map(p => p.documentId)),
    );
    if (
      context
        .links()
        .some(l => l.transactionId === id && referenced.has(l.document))
    ) {
      throw new Error('Pfand: Zuerst zugehörige Pfandrückzahlungen aufheben');
    }
  }
  function move(previousId: string, nextId: string) {
    const record = list().find(r => r.transactionId === previousId);
    if (!record) return;
    const next = context.transactions().find(t => t.id === nextId);
    if (
      !next ||
      next.amountCents !== record.amountCents ||
      next.date !== record.date ||
      normalize(next.payee) !== normalize(record.payee) ||
      context.incomeUsed(nextId) ||
      list().some(r => r.transactionId === nextId) ||
      db
        .prepare('SELECT 1 FROM grant_payments WHERE transaction_id=?')
        .get(nextId)
    ) {
      throw new Error(
        'Konflikt: Pfandrückzahlung bei Importzusammenführung prüfen',
      );
    }
    db.prepare('INSERT INTO status(key,value) VALUES(?,?)').run(
      key(nextId),
      JSON.stringify({
        ...record,
        transactionId: nextId,
        version: record.version + 1,
      }),
    );
    db.prepare('DELETE FROM status WHERE key=?').run(key(previousId));
    audit('import', 'deposit.refund.move', nextId, { previousId });
  }
  return {
    list,
    claims,
    record,
    remove,
    protectDocument,
    protect,
    protectPayment,
    move,
  };
}
