import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';

import { normalize, sameTransaction } from './domain.ts';
import type { Config, Transaction, User } from './domain.ts';

export type ExpenseBasis = {
  id: string;
  owner: string;
  fund: string;
  kind: 'payroll' | 'allowance' | 'pending';
  label: string;
  reference: string;
  from: string;
  through: string;
  version: number;
};
export type DirectExpense = {
  id: string;
  transactionId: string;
  owner: string;
  responsible: string;
  fund: string;
  costTag: string;
  amountCents: number;
  date: string;
  payee: string;
  basis: ExpenseBasis;
  period: string;
  evidence: string;
  unchanged: boolean;
  version: number;
  status: 'review';
};
export function expenseRegister(
  context: {
    db: DatabaseSync;
    atomic: <T>(work: () => T) => T;
    audit: (
      actor: string,
      action: string,
      entity: string,
      detail: unknown,
    ) => void;
    transactions: () => Transaction[];
    links: () => { transactionId: string }[];
    repayments: () => { transactionId: string }[];
    isFee: (transaction: Transaction) => boolean;
    users: () => User[];
    available: (year: number, fund: string) => number;
  },
  config: Config,
) {
  const { db, atomic, audit } = context;
  const expenseKey = (id: string) => `direct-expense:${id}`;
  function read<T>(prefix: string): T[] {
    return db
      .prepare('SELECT value FROM status WHERE key LIKE ? ORDER BY key')
      .all(`${prefix}:%`)
      .map(row => JSON.parse(String(row.value)) as T);
  }
  const bases = () => read<ExpenseBasis>('expense-basis');
  const list = () => read<DirectExpense>('direct-expense');
  function get(id: string): DirectExpense | null {
    const row = db
      .prepare('SELECT value FROM status WHERE key=?')
      .get(expenseKey(id));
    return row ? (JSON.parse(String(row.value)) as DirectExpense) : null;
  }
  function text(value: unknown, min: number, max: number) {
    if (
      typeof value !== 'string' ||
      value.trim().length < min ||
      value.length > max ||
      [...value].some(
        character =>
          character.charCodeAt(0) < 32 &&
          !['\n', '\r', '\t'].includes(character),
      )
    ) {
      throw new Error(
        'Zuordnung: Vertragsreferenz, Zeitraum und Nachweisvermerk vollständig ausfüllen',
      );
    }
    return value.trim();
  }
  function group(actor: User, fund: string) {
    if (
      !config.funds.slice(0, 4).some(row => row.key === fund) ||
      (actor.role !== 'admin' && fund !== actor.defaultFund)
    ) {
      throw new Error(
        'Nur der eigenen Gruppierung zuordnen; andere Budgets benötigen Adminrechte',
      );
    }
  }
  function addBasis(
    actor: User,
    input: {
      fund: string;
      kind: ExpenseBasis['kind'];
      label: string;
      reference: string;
      from: string;
      through?: string;
    },
  ) {
    return atomic(() => {
      group(actor, input.fund);
      if (
        !['payroll', 'allowance'].includes(input.kind) ||
        bases().length >= 500
      ) {
        throw new Error(
          'Zuordnung: Vertragsgrundlage prüfen oder Admin kontaktieren',
        );
      }
      const from = text(input.from, 10, 10),
        through = text(input.through || '2099-12-31', 10, 10);
      for (const date of [from, through]) {
        if (
          !/^20\d\d-\d\d-\d\d$/.test(date) ||
          new Date(`${date}T12:00:00Z`).toISOString().slice(0, 10) !== date
        ) {
          throw new Error('Datum: Vertragszeitraum prüfen');
        }
      }
      if (from > through) throw new Error('Datum: Vertragszeitraum prüfen');
      const basis: ExpenseBasis = {
        id: randomUUID(),
        owner: actor.id,
        fund: input.fund,
        kind: input.kind,
        label: text(input.label, 3, 120),
        reference: text(input.reference, 5, 400),
        from,
        through,
        version: 1,
      };
      db.prepare('INSERT INTO status(key,value) VALUES(?,?)').run(
        `expense-basis:${basis.id}`,
        JSON.stringify(basis),
      );
      audit(actor.id, 'expense.basis', basis.id, basis);
      return basis;
    });
  }
  function assign(
    actor: User,
    input: {
      transactionId: string;
      expected: Transaction;
      basisId: string;
      period: string;
      costTag: string;
      evidence: string;
      unchanged?: boolean;
      recipientIsCouncilMember?: boolean;
    },
  ) {
    return atomic(() => {
      const transaction = context
        .transactions()
        .find(row => row.id === input.transactionId);
      if (!transaction || !sameTransaction(transaction, input.expected)) {
        throw new Error('Konflikt: Umsatz neu laden');
      }
      const basis = bases().find(row => row.id === input.basisId);
      if (!basis) throw new Error('Zuordnung: Vertragsgrundlage fehlt');
      group(actor, basis.fund);
      const category = config.costTags.find(
        row => row.tag === input.costTag && row.selectable !== false,
      );
      if (!category || category.status !== 'eligible') {
        throw new Error('Zuordnung: Zulässige Positivlisten-Kategorie wählen');
      }
      if (
        basis.kind === 'payroll' &&
        !(
          category.tag === 'mw-personal' ||
          /personal|geh[aä]lt/i.test(category.label)
        )
      ) {
        throw new Error(
          'Zuordnung: Gehaltszahlungen benötigen die Personalkosten-Kategorie',
        );
      }
      if (
        basis.kind === 'allowance' &&
        input.recipientIsCouncilMember !== false
      ) {
        throw new Error(
          'Zuordnung: Zusätzliche Aufwandsentschädigungen für Ratsmitglieder nicht freigeben',
        );
      }
      if (
        transaction.amountCents >= 0 ||
        get(transaction.id) ||
        context.links().some(row => row.transactionId === transaction.id) ||
        context
          .repayments()
          .some(row => row.transactionId === transaction.id) ||
        context.isFee(transaction)
      ) {
        throw new Error(
          'Zuordnung: Umsatz ist bereits zugeordnet oder keine freie Auszahlung',
        );
      }
      const period = text(input.period, 7, 7);
      if (
        !/^20\d\d-(0[1-9]|1[0-2])$/.test(period) ||
        period < basis.from.slice(0, 7) ||
        period > basis.through.slice(0, 7)
      ) {
        throw new Error(
          'Datum: Leistungsmonat liegt außerhalb der Vertragsgrundlage',
        );
      }
      const record: DirectExpense = {
        id: randomUUID(),
        transactionId: transaction.id,
        owner: actor.id,
        responsible: actor.id,
        fund: basis.fund,
        costTag: category.tag,
        amountCents: -transaction.amountCents,
        date: transaction.date,
        payee: transaction.payee || '',
        basis: { ...basis },
        period,
        evidence: text(input.evidence, 12, 700),
        unchanged: input.unchanged === true,
        version: 1,
        status: 'review',
      };
      db.prepare('INSERT INTO status(key,value) VALUES(?,?)').run(
        expenseKey(transaction.id),
        JSON.stringify(record),
      );
      audit(actor.id, 'expense.assign', transaction.id, record);
      return record;
    });
  }
  function remove(
    actor: User,
    input: {
      id: string;
      transactionId: string;
      version: number;
      expected: Transaction;
    },
  ) {
    return atomic(() => {
      const record = get(input.transactionId);
      const transaction = context
        .transactions()
        .find(row => row.id === input.transactionId);
      if (
        !record ||
        record.id !== input.id ||
        record.version !== input.version ||
        !sameTransaction(transaction, input.expected)
      ) {
        throw new Error('Konflikt: Zuordnung neu laden');
      }
      if (
        (record.basis.kind === 'pending' && actor.role !== 'admin') ||
        (record.owner !== actor.id && actor.role !== 'admin')
      ) {
        throw new Error('Nur eigene Zuordnungen aufheben');
      }
      db.prepare('DELETE FROM status WHERE key=?').run(
        expenseKey(input.transactionId),
      );
      audit(actor.id, 'expense.remove', input.transactionId, record);
    });
  }
  function assignPending(
    actor: User,
    input: {
      transactionId: string;
      expected: Transaction;
      fund: string;
      responsible: string;
      reason: string;
    },
  ) {
    if (actor.role !== 'admin') throw new Error('Adminrechte erforderlich');
    return atomic(() => {
      const transaction = context
        .transactions()
        .find(t => t.id === input.transactionId);
      if (!transaction || !sameTransaction(transaction, input.expected)) {
        throw new Error('Konflikt: Umsatz neu laden');
      }
      if (!config.funds.some(f => f.key === input.fund)) {
        throw new Error('Zuordnung: Budget prüfen');
      }
      const responsible = context
        .users()
        .find(
          u =>
            u.id === input.responsible &&
            u.role === 'member' &&
            u.defaultFund === input.fund,
        );
      if (input.fund !== config.funds[4].key && !responsible) {
        throw new Error(
          'Zuordnung: Verantwortliche Person der Gruppierung wählen',
        );
      }
      if (
        transaction.amountCents >= 0 ||
        get(transaction.id) ||
        context.links().some(l => l.transactionId === transaction.id) ||
        context.repayments().some(r => r.transactionId === transaction.id) ||
        context.isFee(transaction)
      ) {
        throw new Error(
          'Zuordnung: Umsatz ist bereits zugeordnet oder keine freie Auszahlung',
        );
      }
      if (
        input.fund === config.funds[4].key &&
        context.available(Number(transaction.date.slice(0, 4)), input.fund) <
          -transaction.amountCents
      ) {
        throw new Error(
          'Zuordnung: AG Allgemein hat nicht genug verfügbares Guthaben',
        );
      }
      const reason = text(input.reason, 5, 700);
      const record: DirectExpense = {
        id: randomUUID(),
        transactionId: transaction.id,
        owner: actor.id,
        responsible: responsible?.id || actor.id,
        fund: input.fund,
        costTag: '',
        amountCents: -transaction.amountCents,
        date: transaction.date,
        payee: transaction.payee || '',
        basis: {
          id: '',
          owner: actor.id,
          fund: input.fund,
          kind: 'pending',
          label: 'Beleg ausstehend',
          reference: reason,
          from: transaction.date,
          through: transaction.date,
          version: 1,
        },
        period: transaction.date.slice(0, 7),
        evidence: reason,
        unchanged: false,
        version: 1,
        status: 'review',
      };
      db.prepare('INSERT INTO status(key,value) VALUES(?,?)').run(
        expenseKey(transaction.id),
        JSON.stringify(record),
      );
      audit(actor.id, 'expense.pending', transaction.id, record);
      return record;
    });
  }
  function fulfillPending(actor: User, transactionId: string, funds: string[]) {
    const record = get(transactionId);
    if (!record || record.basis.kind !== 'pending') return;
    if (!funds.length || funds.some(f => f !== record.fund)) {
      throw new Error(
        'Zuordnung: Rechnungen müssen dem vorläufig zugeordneten Budget entsprechen; Admin kann die vorläufige Zuordnung aufheben',
      );
    }
    db.prepare('DELETE FROM status WHERE key=?').run(expenseKey(transactionId));
    audit(actor.id, 'expense.pending.fulfilled', transactionId, record);
  }
  function protect(transaction: Transaction) {
    const record = get(transaction.id);
    if (
      record &&
      (record.amountCents !== -transaction.amountCents ||
        record.date !== transaction.date ||
        normalize(record.payee) !== normalize(transaction.payee) ||
        context.isFee(transaction))
    ) {
      throw new Error(
        'Umsatzänderung widerspricht einer Zuordnung ohne Rechnung; zuerst aufheben',
      );
    }
  }
  function move(previousId: string, nextId: string) {
    const record = get(previousId);
    if (!record) return;
    const target = context.transactions().find(row => row.id === nextId);
    if (
      !target ||
      record.amountCents !== -target.amountCents ||
      record.date !== target.date ||
      normalize(record.payee) !== normalize(target.payee) ||
      context.isFee(target)
    ) {
      throw new Error(
        'Konflikt: Zahlungsdaten bei Importzusammenführung prüfen',
      );
    }
    if (
      get(nextId) ||
      context.links().some(row => row.transactionId === nextId) ||
      context.repayments().some(row => row.transactionId === nextId)
    ) {
      throw new Error(
        'Konflikt: Zuordnung ohne Rechnung bei Importzusammenführung prüfen',
      );
    }
    db.prepare('INSERT INTO status(key,value) VALUES(?,?)').run(
      expenseKey(nextId),
      JSON.stringify({
        ...record,
        transactionId: nextId,
        version: record.version + 1,
      }),
    );
    db.prepare('DELETE FROM status WHERE key=?').run(expenseKey(previousId));
    audit('import', 'expense.move', nextId, { previousId });
  }
  return {
    bases,
    list,
    get,
    addBasis,
    assign,
    assignPending,
    fulfillPending,
    remove,
    protect,
    move,
  };
}
