import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { chmodSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import type { BankFile } from './bank-files.ts';
import { depositRegister } from './deposits.ts';
import {
  candidates,
  cents,
  grantCalendarMonth,
  grantMonths,
  grantSchedule,
  isBankFee,
  sameTransaction,
  splitShared,
  validateFields,
} from './domain.ts';
import type {
  Assignment,
  Config,
  Fields,
  Transaction,
  User,
} from './domain.ts';
import { validateBudgetYear, virtualLedger } from './ledger.ts';
import type { Repayment } from './ledger.ts';
import { expenseRegister } from './non-invoice.ts';
import { overpaymentRegister } from './overpayments.ts';
import { passwordHash, verifyPassword } from './passwords.ts';
import { statementPositions } from './statement-order.ts';
export { passwordHash } from './passwords.ts';

export type Document = {
  id: string;
  owner: string;
  name: string;
  mime: string;
  hash: string;
  fields: Fields;
  assignment: Assignment | null;
  version: number;
  state: string;
  error: string | null;
  text: string;
  published: string | null;
};
type Row = Record<string, unknown>;
export function mimeOf(data: Buffer): string {
  if (data.subarray(0, 5).toString() === '%PDF-') return 'application/pdf';
  if (
    data.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
  ) {
    return 'image/png';
  }
  if (data[0] === 255 && data[1] === 216 && data[2] === 255) {
    return 'image/jpeg';
  }
  throw new Error('Nur PDF, PNG und JPEG sind zugelassen');
}
export function createStore(
  filename: string,
  config: Config,
  options: { now?: () => Date } = {},
) {
  mkdirSync(dirname(filename), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(filename);
  chmodSync(filename, 0o600);
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY, name TEXT UNIQUE NOT NULL, role TEXT NOT NULL, fund TEXT NOT NULL, password TEXT NOT NULL, enabled INTEGER NOT NULL DEFAULT 1);
    CREATE TABLE IF NOT EXISTS sessions(hash TEXT PRIMARY KEY, user TEXT REFERENCES users(id), expires INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS calendar_user_managers(user TEXT PRIMARY KEY REFERENCES users(id),manager TEXT NOT NULL REFERENCES users(id));
    CREATE TABLE IF NOT EXISTS documents(id TEXT PRIMARY KEY, owner TEXT REFERENCES users(id), name TEXT NOT NULL, mime TEXT NOT NULL, hash TEXT UNIQUE NOT NULL, blob BLOB NOT NULL, fields TEXT NOT NULL DEFAULT '{}', assignment TEXT, version INTEGER NOT NULL DEFAULT 1, state TEXT NOT NULL DEFAULT 'pending', error TEXT, text TEXT NOT NULL DEFAULT '', published TEXT);
    CREATE TABLE IF NOT EXISTS transactions(id TEXT PRIMARY KEY, data TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS grant_payments(transaction_id TEXT PRIMARY KEY REFERENCES transactions(id), period TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS fee_overrides(transaction_id TEXT PRIMARY KEY REFERENCES transactions(id), is_fee INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS repayments(transaction_id TEXT REFERENCES transactions(id),year INTEGER NOT NULL,fund TEXT NOT NULL,amount INTEGER NOT NULL,PRIMARY KEY(transaction_id,fund));
    CREATE TABLE IF NOT EXISTS links(document TEXT REFERENCES documents(id), transaction_id TEXT REFERENCES transactions(id), amount INTEGER NOT NULL, PRIMARY KEY(document,transaction_id));
    CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, actor TEXT NOT NULL, action TEXT NOT NULL, entity TEXT NOT NULL, detail TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS status(key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS jobs(document TEXT PRIMARY KEY REFERENCES documents(id), attempts INTEGER NOT NULL DEFAULT 0, available INTEGER NOT NULL DEFAULT 0, lease INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS document_trash(document TEXT PRIMARY KEY REFERENCES documents(id),at TEXT NOT NULL);
    PRAGMA user_version=1;`);
  let atomicDepth = 0;
  function atomic<T>(fn: () => T): T {
    if (atomicDepth > 0) {
      const savepoint = `portal_nested_${atomicDepth}`;
      db.exec(`SAVEPOINT ${savepoint}`);
      atomicDepth++;
      try {
        const result = fn();
        db.exec(`RELEASE ${savepoint}`);
        return result;
      } catch (error) {
        db.exec(`ROLLBACK TO ${savepoint}; RELEASE ${savepoint}`);
        throw error;
      } finally {
        atomicDepth--;
      }
    }
    db.exec('BEGIN IMMEDIATE');
    atomicDepth++;
    try {
      const result = fn();
      db.exec('COMMIT');
      return result;
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    } finally {
      atomicDepth--;
    }
  }
  function audit(
    actor: string,
    action: string,
    entity: string,
    detail: unknown,
  ) {
    db.prepare(
      'INSERT INTO audit(at,actor,action,entity,detail) VALUES(?,?,?,?,?)',
    ).run(
      new Date().toISOString(),
      actor,
      action,
      entity,
      JSON.stringify(detail),
    );
  }
  function user(row: Row): User {
    if (!['admin', 'member', 'calendar'].includes(String(row.role))) {
      throw new Error('Kontorolle prüfen');
    }
    return {
      id: String(row.id),
      name: String(row.name),
      role: row.role as User['role'],
      defaultFund: String(row.fund),
      mustChangePassword: !!row.must_change_password,
    };
  }
  function users(): User[] {
    return db.prepare('SELECT * FROM users WHERE enabled=1').all().map(user);
  }
  function addUser(
    name: string,
    role: User['role'],
    fund: string,
    password: string,
    actor = 'setup',
  ) {
    return addUserHash(name, role, fund, passwordHash(password), actor);
  }
  function addUserHash(
    name: string,
    role: User['role'],
    fund: string,
    hash: string,
    actor = 'setup',
  ) {
    if (
      !name ||
      name.length > 80 ||
      (role !== 'calendar' && !config.funds.some(f => f.key === fund)) ||
      !['admin', 'member', 'calendar'].includes(role) ||
      !/^s2:[a-f0-9]{32}:[a-f0-9]{128}$/.test(hash)
    ) {
      throw new Error('Benutzerdaten prüfen');
    }
    return atomic(() => {
      if (users().length >= 20) {
        throw new Error('Maximal zwanzig aktive Konten');
      }
      const id = randomUUID();
      db.prepare(
        'INSERT INTO users(id,name,role,fund,password) VALUES(?,?,?,?,?)',
      ).run(id, name, role, role === 'calendar' ? '' : fund, hash);
      audit(actor, 'user.create', id, {
        name,
        role,
        fund: role === 'calendar' ? '' : fund,
      });
      return id;
    });
  }
  function login(name: string, password: string): string | null {
    const row = db
      .prepare('SELECT * FROM users WHERE name=? AND enabled=1')
      .get(name);
    // Perform the same expensive operation when the account is unknown.
    const valid = row
      ? verifyPassword(password, String(row.password))
      : (verifyPassword(password, `s2:unknown-account:${'0'.repeat(128)}`),
        false);
    if (!row || !valid) return null;
    const token = randomBytes(32).toString('hex');
    db.prepare('DELETE FROM sessions WHERE expires<?').run(Date.now());
    db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(
      digest(token),
      String(row.id),
      Date.now() + 8 * 3600000,
    );
    audit(String(row.id), 'session.login', String(row.id), {});
    return token;
  }
  function session(token: string): User | null {
    const row = db
      .prepare(
        'SELECT users.* FROM users JOIN sessions ON users.id=sessions.user WHERE sessions.hash=? AND sessions.expires>? AND enabled=1',
      )
      .get(digest(token), Date.now());
    return row ? user(row) : null;
  }
  function document(row: Row): Document {
    return {
      id: String(row.id),
      owner: String(row.owner),
      name: String(row.name),
      mime: String(row.mime),
      hash: String(row.hash),
      fields: JSON.parse(String(row.fields)),
      assignment: row.assignment ? JSON.parse(String(row.assignment)) : null,
      version: Number(row.version),
      state: String(row.state),
      error: row.error ? String(row.error) : null,
      text: String(row.text),
      published: row.published ? String(row.published) : null,
    };
  }
  function get(id: string, includeDeleted = false): Document {
    if (
      !includeDeleted &&
      db.prepare('SELECT document FROM document_trash WHERE document=?').get(id)
    ) {
      throw new Error('Zuordnung: Beleg liegt im Papierkorb');
    }
    const row = db
      .prepare(
        'SELECT id,owner,name,mime,hash,fields,assignment,version,state,error,text,published FROM documents WHERE id=?',
      )
      .get(id);
    if (!row) throw new Error('Beleg nicht gefunden');
    return document(row);
  }
  function documents(includeText = true): Document[] {
    return db
      .prepare(
        `SELECT id,owner,name,mime,hash,fields,assignment,version,state,error,${includeText ? 'text' : "'' AS text"},published FROM documents WHERE id NOT IN (SELECT document FROM document_trash) ORDER BY rowid DESC`,
      )
      .all()
      .map(document);
  }
  function upload(
    actor: User,
    name: string,
    data: Buffer,
    assignment?: Assignment,
  ) {
    if (
      !data.length ||
      data.length > 10 * 1024 * 1024 ||
      !name ||
      name.length > 180 ||
      [...name].some(
        character =>
          character.charCodeAt(0) < 32 ||
          character === '/' ||
          character === '\\',
      )
    ) {
      throw new Error('Dateiname oder Größe ungültig (maximal 10 MB)');
    }
    const mime = mimeOf(data);
    const hash = digest(data);
    return atomic(() => {
      const old = db.prepare('SELECT id FROM documents WHERE hash=?').get(hash);
      if (old) {
        get(String(old.id));
        return { id: String(old.id), duplicate: true };
      }
      if (
        assignment &&
        assignment.kind !== 'shared' &&
        (assignment.kind === 'general' ||
          assignment.fund === config.funds[4].key) &&
        accounts(
          assignment.budgetYear ||
            Number(
              grantCalendarMonth(options.now?.() || new Date()).slice(0, 4),
            ),
        ).accounts[4].availableCents <= 0
      ) {
        throw new Error(
          'Zuordnung: AG Allgemein hat kein verfügbares Guthaben; anderen Kostenträger wählen',
        );
      }
      if (
        Number(
          db
            .prepare(
              'SELECT COALESCE(SUM(length(blob)),0) AS size FROM documents',
            )
            .get()?.size,
        ) +
          data.length >
        2 * 1024 ** 3
      ) {
        throw new Error('Belegspeicher voll');
      }
      const id = randomUUID();
      db.prepare(
        'INSERT INTO documents(id,owner,name,mime,hash,blob) VALUES(?,?,?,?,?,?)',
      ).run(id, actor.id, name, mime, hash, data);
      db.prepare('INSERT INTO jobs(document) VALUES(?)').run(id);
      audit(actor.id, 'document.upload', id, { name, hash });
      if (assignment) update(actor, [{ id, version: 1, assignment }]);
      return { id, duplicate: false };
    });
  }
  function authorized(actor: User, doc: Document) {
    if (actor.role !== 'admin' && doc.owner !== actor.id) {
      throw new Error('Nur eigene Belege dürfen bearbeitet werden');
    }
  }
  function update(
    actor: User,
    items: {
      id: string;
      version: number;
      fields?: Fields;
      assignment?: Assignment;
    }[],
  ) {
    if (!items.length || items.length > 100) {
      throw new Error('Stapelgröße prüfen');
    }
    if (new Set(items.map(item => item.id)).size !== items.length) {
      throw new Error('Beleg mehrfach im Stapel');
    }
    return atomic(() =>
      items.map(item => {
        const old = get(item.id);
        authorized(actor, old);
        if (old.version !== item.version) {
          throw new Error('Konflikt: Beleg wurde geändert. Bitte neu laden.');
        }
        if (old.published) {
          throw new Error('Veröffentlichte Zuordnung in Actual korrigieren');
        }
        const fields = item.fields ? validateFields(item.fields) : old.fields;
        if (old.fields.invoiceItems && item.fields && !fields.invoiceItems) {
          throw new Error(
            'Beleg: Enthaltene Rechnungen dürfen beim Bearbeiten nicht verloren gehen',
          );
        }
        if (
          item.fields &&
          db
            .prepare('SELECT document FROM jobs WHERE document=? AND lease>?')
            .get(old.id, Date.now())
        ) {
          throw new Error('Beleg wird gerade erkannt. Bitte später speichern.');
        }
        const assignment = item.assignment ?? old.assignment;
        deposits.protectDocument(old.id, fields, assignment);
        overpayments.protectDocument(old.id, fields, assignment);
        if (assignment) {
          const tag = config.costTags.find(t => t.tag === assignment.costTag);
          if (item.assignment && tag?.selectable === false) {
            throw new Error(
              'Zuordnung: Kostenart ist laut Positivliste nicht für neue Zuordnungen auswählbar',
            );
          }
          if (
            !users().some(u => u.id === assignment.responsible) ||
            !config.funds.some(f => f.key === assignment.fund) ||
            !tag ||
            !['personal', 'group', 'shared', 'general'].includes(
              assignment.kind,
            )
          ) {
            throw new Error('Zuordnung prüfen');
          }
          assignment.eligible = tag.status === 'eligible';
          if (assignment.kind === 'general') {
            assignment.fund = config.funds[4].key;
          }
          if (
            assignment.budgetYear !== undefined &&
            (!Number.isInteger(assignment.budgetYear) ||
              assignment.budgetYear < 2020 ||
              assignment.budgetYear > 2099)
          ) {
            throw new Error('Zuordnung: Budgetjahr prüfen');
          }
          if (
            actor.role !== 'admin' &&
            assignment.kind !== 'general' &&
            assignment.kind !== 'shared' &&
            assignment.fund !== actor.defaultFund
          ) {
            throw new Error(
              'Zuordnung: Nur die eigene Gruppierung darf belastet werden',
            );
          }
        }
        const linked = db
          .prepare('SELECT SUM(amount) AS total FROM links WHERE document=?')
          .get(old.id);
        if (Number(linked?.total || 0) > (fields.amountCents ?? 0)) {
          throw new Error('Zuordnung übersteigt Belegbetrag');
        }
        db.prepare(
          'UPDATE documents SET fields=?, assignment=?, version=version+1 WHERE id=?',
        ).run(
          JSON.stringify(fields),
          assignment ? JSON.stringify(assignment) : null,
          old.id,
        );
        if (item.fields) {
          db.prepare('DELETE FROM jobs WHERE document=?').run(old.id);
        }
        if (old.state === 'budget-blocked') {
          db.prepare(
            "UPDATE documents SET state='review',error=NULL WHERE id=?",
          ).run(old.id);
        }
        ensureGeneralBudget(old.id);
        if (item.fields) {
          db.prepare(
            "UPDATE documents SET state='review',error=NULL WHERE id=?",
          ).run(old.id);
        }
        audit(actor.id, 'document.update', old.id, {
          before: { fields: old.fields, assignment: old.assignment },
          after: { fields, assignment },
        });
        return get(old.id);
      }),
    );
  }
  function transactions(): Transaction[] {
    return db
      .prepare('SELECT data FROM transactions ORDER BY rowid')
      .all()
      .map(r => JSON.parse(String(r.data)));
  }
  function importTransactions(actor: string, rows: Transaction[]) {
    if (rows.length > 10000) throw new Error('Zu viele Umsätze');
    for (const t of rows) {
      cents(t.amountCents);
      if (!t.id || t.id.length > 200 || !/^\d{4}-\d{2}-\d{2}$/.test(t.date)) {
        throw new Error('Umsatz prüfen');
      }
    }
    return atomic(() => {
      for (const t of rows) {
        expenses.protect(t);
        deposits.protect(t);
        overpayments.protect(t);
        const grant = db
          .prepare('SELECT period FROM grant_payments WHERE transaction_id=?')
          .get(t.id);
        const refund = db
          .prepare('SELECT 1 FROM repayments WHERE transaction_id=?')
          .get(t.id);
        const oldRow =
          grant || refund
            ? db.prepare('SELECT data FROM transactions WHERE id=?').get(t.id)
            : null;
        const old = oldRow
          ? (JSON.parse(String(oldRow.data)) as Transaction)
          : null;
        if (
          refund &&
          old &&
          (old.amountCents !== t.amountCents || old.date !== t.date)
        ) {
          throw new Error(
            'Umsatzänderung widerspricht bestätigter Rückzahlung',
          );
        }
        if (
          grant &&
          old &&
          (old.amountCents !== t.amountCents || old.date !== t.date)
        ) {
          throw new Error(
            'Umsatzänderung widerspricht bestätigtem Zuschuss; Zuordnung zuerst lösen',
          );
        }
        const linked = Number(
          db
            .prepare(
              'SELECT COALESCE(SUM(amount),0) AS total FROM links WHERE transaction_id=?',
            )
            .get(t.id)?.total,
        );
        if (linked > Math.max(0, -t.amountCents)) {
          throw new Error('Umsatzänderung widerspricht bestätigten Belegen');
        }
        db.prepare(
          'INSERT INTO transactions VALUES(?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data',
        ).run(t.id, JSON.stringify(t));
        if (
          t.importedId &&
          !t.id.startsWith('bank-file:') &&
          !t.id.startsWith('csv:')
        ) {
          const stubs = db
            .prepare(
              "SELECT id,data FROM transactions WHERE id<>? AND json_extract(data,'$.importedId')=? AND (id LIKE 'bank-file:%' OR id LIKE 'csv:%')",
            )
            .all(t.id, t.importedId);
          for (const stub of stubs) {
            const previous = JSON.parse(String(stub.data)) as Transaction;
            if (
              previous.amountCents !== t.amountCents ||
              previous.date !== t.date
            ) {
              throw new Error(
                'Umsatz: Importschlüssel hat abweichende Buchungsdaten',
              );
            }
            const previousLinks = links().filter(
              link => link.transactionId === stub.id,
            );
            for (const link of previousLinks) {
              const duplicate = links().find(
                other =>
                  other.document === link.document &&
                  other.transactionId === t.id,
              );
              if (duplicate && duplicate.amount !== link.amount) {
                throw new Error(
                  'Konflikt: Beleganteile bei Importzusammenführung prüfen',
                );
              }
              if (!duplicate) {
                db.prepare(
                  'INSERT INTO links(document,transaction_id,amount) VALUES(?,?,?)',
                ).run(link.document, t.id, link.amount);
              }
            }
            db.prepare('DELETE FROM links WHERE transaction_id=?').run(
              String(stub.id),
            );
            const total = links()
              .filter(link => link.transactionId === t.id)
              .reduce((sum, link) => sum + link.amount, 0);
            if (total > Math.max(0, -t.amountCents)) {
              throw new Error(
                'Konflikt: Belegsumme übersteigt den Actual-Umsatz',
              );
            }
            if (
              db
                .prepare(
                  "SELECT name FROM sqlite_master WHERE type='table' AND name='bank_file_entries'",
                )
                .get()
            ) {
              db.prepare(
                "UPDATE bank_file_entries SET transaction_id=?,state='complete' WHERE transaction_id=?",
              ).run(t.id, String(stub.id));
            }
            moveFinancialRules(String(stub.id), t.id);
            db.prepare('DELETE FROM transactions WHERE id=?').run(
              String(stub.id),
            );
            audit(actor, 'transactions.stub-resolved', t.id, {
              previousId: stub.id,
              importedId: t.importedId,
            });
          }
        }
      }
      audit(actor, 'transactions.import', 'account', { count: rows.length });
    });
  }
  function links() {
    return db
      .prepare(
        'SELECT document,transaction_id AS transactionId,amount FROM links',
      )
      .all() as { document: string; transactionId: string; amount: number }[];
  }
  function link(
    actor: User,
    id: string,
    version: number,
    parts: { transactionId: string; amount: number }[],
  ) {
    return atomic(() => {
      const doc = get(id);
      authorized(actor, doc);
      if (doc.version !== version) throw new Error('Konflikt: Bitte neu laden');
      if (links().some(link => link.document === id)) {
        throw new Error(
          'Zuordnung: Beleg bereits mit einer Zahlung verknüpft. Bestehende Zuordnung zuerst ausdrücklich aufheben',
        );
      }
      if (
        doc.published ||
        !parts.length ||
        parts.length > 50 ||
        new Set(parts.map(p => p.transactionId)).size !== parts.length
      ) {
        throw new Error('Verknüpfungen prüfen');
      }
      const total = parts.reduce((sum, p) => sum + cents(p.amount), 0);
      if (!doc.assignment) {
        throw new Error(
          'Zuordnung: Beleg zuerst einer Positivlisten-Kategorie und einem Budget zuordnen',
        );
      }
      if (doc.state === 'budget-blocked') {
        throw new Error(
          'Zuordnung: AG-Guthaben reicht nicht; anderen Kostenträger wählen',
        );
      }
      if (total !== doc.fields.amountCents || parts.some(p => p.amount <= 0)) {
        throw new Error('Teilbeträge müssen dem Belegbetrag entsprechen');
      }
      db.prepare('DELETE FROM links WHERE document=?').run(id);
      for (const part of parts) {
        overpayments.protectPayment(part.transactionId);
        const t = transactions().find(t => t.id === part.transactionId);
        const provisional = expenses.get(part.transactionId);
        if (provisional?.basis.kind === 'pending') {
          if (parts.length !== 1 || part.amount !== provisional.amountCents) {
            throw new Error(
              'Zuordnung: Alle Rechnungen für diese vorläufige Zuordnung gemeinsam verknüpfen',
            );
          }
          expenses.fulfillPending(actor, part.transactionId, [
            doc.assignment.kind === 'general'
              ? config.funds[4].key
              : doc.assignment.kind === 'shared'
                ? ''
                : doc.assignment.fund,
          ]);
        }
        const used = Number(
          db
            .prepare(
              'SELECT COALESCE(SUM(amount),0) AS total FROM links WHERE transaction_id=?',
            )
            .get(part.transactionId)?.total,
        );
        if (
          !t ||
          t.amountCents >= 0 ||
          used + part.amount > -t.amountCents ||
          repayments().some(row => row.transactionId === part.transactionId) ||
          expenses.get(part.transactionId)
        ) {
          throw new Error('Umsatzbetrag ist bereits belegt oder passt nicht');
        }
        db.prepare('INSERT INTO links VALUES(?,?,?)').run(
          id,
          part.transactionId,
          part.amount,
        );
      }
      db.prepare('UPDATE documents SET version=version+1 WHERE id=?').run(id);
      audit(actor.id, 'document.link', id, parts);
      ensureGeneralBudget(id);
    });
  }
  function status(key: string, value?: unknown) {
    if (value !== undefined) {
      db.prepare(
        'INSERT INTO status VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value',
      ).run(key, JSON.stringify(value));
    }
    const row = db.prepare('SELECT value FROM status WHERE key=?').get(key);
    return row ? JSON.parse(String(row.value)) : null;
  }
  function claimJob(): Document | null {
    return atomic(() => {
      const row = db
        .prepare(
          'SELECT document FROM jobs WHERE available<=? AND lease<? AND attempts<3 LIMIT 1',
        )
        .get(Date.now(), Date.now());
      if (!row) return null;
      db.prepare(
        'UPDATE jobs SET lease=?,attempts=attempts+1 WHERE document=?',
      ).run(Date.now() + 300000, String(row.document));
      return get(String(row.document));
    });
  }
  function finishJob(id: string, text: string, fields: Fields, error?: string) {
    atomic(() => {
      if (
        db
          .prepare('SELECT document FROM document_trash WHERE document=?')
          .get(id)
      ) {
        return;
      }
      const doc = get(id);
      db.prepare(
        'UPDATE documents SET state=?,text=?,fields=?,error=?,version=version+1 WHERE id=?',
      ).run(
        error ? 'error' : 'review',
        text.slice(0, 100000),
        JSON.stringify({ ...fields, ...doc.fields }),
        error || null,
        id,
      );
      if (error) {
        db.prepare('UPDATE jobs SET lease=0,available=? WHERE document=?').run(
          Date.now() + 60000,
          id,
        );
      } else {
        db.prepare('DELETE FROM jobs WHERE document=?').run(id);
      }
      audit('worker', 'document.extract', id, { success: !error });
      if (!error) {
        try {
          ensureGeneralBudget(id);
        } catch {
          db.prepare(
            "UPDATE documents SET state='budget-blocked',error=? WHERE id=?",
          ).run(
            'AG Allgemein hat nicht genug verfügbares Guthaben. Bitte einen anderen Kostenträger wählen.',
            id,
          );
        }
      }
    });
  }
  let statementOrderCache:
    | { key: string; positions: Map<string, number> }
    | undefined;
  function displayTransactions(rows: Transaction[]): Transaction[] {
    if (
      !db
        .prepare(
          "SELECT 1 FROM sqlite_master WHERE type='table' AND name='bank_file_batches'",
        )
        .get()
    ) {
      return rows;
    }
    const batch = db
      .prepare(
        "SELECT id,version FROM bank_file_batches WHERE state='committed' ORDER BY created_at DESC,rowid DESC LIMIT 1",
      )
      .get();
    if (!batch) return rows;
    const key = `${String(batch.id)}:${String(batch.version)}`;
    if (statementOrderCache?.key !== key) {
      // Only the latest bounded statement metadata, never its original file BLOB.
      const data = db
        .prepare('SELECT data FROM bank_file_batches WHERE id=?')
        .get(batch.id);
      statementOrderCache = {
        key,
        positions: statementPositions(
          JSON.parse(String(data?.data)) as BankFile,
        ),
      };
    }
    const positions = statementOrderCache.positions;
    return rows.map(row => ({
      ...row,
      statementOrder: row.importedId
        ? positions.get(row.importedId)
        : undefined,
    }));
  }
  function snapshot() {
    const docs = documents(),
      txs = transactions(),
      allLinks = links(),
      directExpenses = expenses.list(),
      directIds = new Set(
        directExpenses
          .filter(row => row.basis.kind !== 'pending')
          .map(row => row.transactionId),
      );
    return {
      documents: docs.map(d => ({
        ...d,
        text: d.text.slice(0, 3000),
        matching: candidates(
          d.fields,
          txs.filter(
            t =>
              !directIds.has(t.id) &&
              allLinks
                .filter(l => l.transactionId === t.id && l.document !== d.id)
                .reduce((s, l) => s + l.amount, 0) < -t.amountCents,
          ),
        ),
      })),
      trash: db
        .prepare(
          'SELECT d.id,d.owner,d.name,d.mime,d.hash,d.fields,d.assignment,d.version,d.state,d.error,d.text,d.published,t.at AS deletedAt FROM documents d JOIN document_trash t ON t.document=d.id ORDER BY t.at DESC',
        )
        .all()
        .map(row => ({ ...document(row), deletedAt: String(row.deletedAt) })),
      transactions: displayTransactions(txs),
      directExpenses,
      depositClaims: deposits.claims(),
      depositRefunds: deposits.list(),
      overpaymentRefunds: overpayments.list(),
      overpaymentSources: overpayments.sources(),
      expenseBases: expenses.bases(),
      links: allLinks,
      users: users().filter(row => row.role !== 'calendar'),
      config: {
        testMode: config.testMode === true,
        actualConfigured: !!config.actual,
        grantRecurringFrom: config.grantRecurringFrom,
        funds: config.funds.map(({ key, name, monthlyCents }) => ({
          key,
          name,
          monthlyCents,
        })),
        costTags: config.costTags,
      },
      bank: status('bank'),
      bankAccount: bankAccount(),
      budgets: accounts(
        Number(grantCalendarMonth(options.now?.() || new Date()).slice(0, 4)),
      ),
      financing: financing(),
      repayments: repayments(),
      missing: txs
        .filter(
          t =>
            t.amountCents < 0 &&
            !directIds.has(t.id) &&
            !repayments().some(row => row.transactionId === t.id) &&
            allLinks
              .filter(l => l.transactionId === t.id)
              .reduce((s, l) => s + l.amount, 0) +
              overpayments
                .list()
                .filter(r => r.sourceTransactionId === t.id)
                .reduce((sum, r) => sum + r.amountCents, 0) <
              -t.amountCents,
        )
        .map(t => t.id),
    };
  }
  function report(year: number) {
    const data = snapshot();
    const directById = new Map(
      data.directExpenses.map(row => [row.transactionId, row]),
    );
    return data.transactions
      .filter(t => t.date.startsWith(`${year}-`))
      .map(t => {
        const docs = data.documents.filter(d =>
          data.links.some(l => l.document === d.id && l.transactionId === t.id),
        );
        const coveredCents = data.links
          .filter(l => l.transactionId === t.id)
          .reduce((s, l) => s + l.amount, 0);
        const fee = feeAllocation(t, coveredCents);
        const refund = repayments().filter(row => row.transactionId === t.id);
        const overpaymentReturns = overpayments
          .list()
          .filter(r => r.sourceTransactionId === t.id);
        return {
          transaction: t,
          bankFee: fee,
          directExpense: directById.get(t.id) || null,
          overpaymentReturns,
          repayments: refund,
          missingReceipt:
            !refund.length &&
            (!directById.has(t.id) ||
              directById.get(t.id)?.basis.kind === 'pending') &&
            t.amountCents < 0 &&
            coveredCents +
              overpaymentReturns.reduce((sum, r) => sum + r.amountCents, 0) <
              -t.amountCents,
          missingAssignment:
            t.amountCents < 0 &&
            !refund.length &&
            !directById.has(t.id) &&
            !fee &&
            (docs.length === 0 || docs.some(d => !d.assignment)),
          documents: docs.map(d => {
            const amount =
              data.links.find(
                l => l.document === d.id && l.transactionId === t.id,
              )?.amount || 0;
            return {
              id: d.id,
              uploader: d.owner,
              fields: d.fields,
              assignment: d.assignment,
              linkedCents: amount,
              fundAllocations: d.assignment
                ? fee
                  ? { [fee.fund]: amount }
                  : d.assignment.kind === 'shared'
                    ? splitShared(amount, config.sharedWeights)
                    : { [d.assignment.fund]: amount }
                : null,
            };
          }),
        };
      });
  }
  function fundingCheck(year: number) {
    const rows = report(year).filter(
      row => row.transaction.amountCents < 0 && !row.repayments.length,
    );
    let eligibleAssignedCents = 0;
    let ineligibleAssignedCents = 0;
    const outgoingCents = rows.reduce(
      (sum, row) => sum - row.transaction.amountCents,
      0,
    );
    for (const row of rows) {
      if (row.bankFee) {
        if (row.bankFee.status === 'eligible') {
          eligibleAssignedCents -= row.transaction.amountCents;
        }
        if (row.bankFee.status === 'ineligible') {
          ineligibleAssignedCents -= row.transaction.amountCents;
        }
        continue;
      }
      for (const document of row.documents) {
        const status = config.costTags.find(
          tag => tag.tag === document.assignment?.costTag,
        )?.status;
        if (status === 'eligible') {
          eligibleAssignedCents += document.linkedCents;
        } else if (status === 'ineligible') {
          ineligibleAssignedCents += document.linkedCents;
        }
      }
    }
    const refunded = deposits
      .list()
      .flatMap(r => r.parts.flatMap(p => p.portions))
      .filter(p => p.year === year);
    const refundedCents =
      refunded.reduce((sum, p) => sum + p.amountCents, 0) +
      overpayments
        .list()
        .filter(r => r.sourceYear === year)
        .reduce((sum, r) => sum + r.amountCents, 0);
    for (const p of refunded) {
      const status = config.costTags.find(t => t.tag === p.costTag)?.status;
      if (status === 'eligible') eligibleAssignedCents -= p.amountCents;
      if (status === 'ineligible') ineligibleAssignedCents -= p.amountCents;
    }
    return {
      outgoingCents: outgoingCents - refundedCents,
      eligibleAssignedCents,
      ineligibleAssignedCents,
      needsReviewCents:
        outgoingCents -
        refundedCents -
        eligibleAssignedCents -
        ineligibleAssignedCents,
    };
  }
  function feeAllocation(transaction: Transaction, coveredCents = 0) {
    const rule = config.bankFees;
    if (!rule || transaction.amountCents >= 0) return null;
    const override = db
      .prepare('SELECT is_fee FROM fee_overrides WHERE transaction_id=?')
      .get(transaction.id);
    if (!(override ? Boolean(override.is_fee) : isBankFee(transaction))) {
      return null;
    }
    return {
      fund: rule.fund,
      costTag: rule.costTag,
      status:
        config.costTags.find(tag => tag.tag === rule.costTag)?.status ||
        'review',
      amountCents: Math.max(0, -transaction.amountCents - coveredCents),
      automatic: !override,
    };
  }
  function fundExpenses(year: number) {
    const totals = new Map(config.funds.map(f => [f.key, 0]));
    for (const row of report(year)) {
      if (row.bankFee) {
        totals.set(
          row.bankFee.fund,
          (totals.get(row.bankFee.fund) || 0) - row.transaction.amountCents,
        );
      } else if (row.directExpense) {
        totals.set(
          row.directExpense.fund,
          (totals.get(row.directExpense.fund) || 0) +
            row.directExpense.amountCents,
        );
      } else {
        for (const document of row.documents) {
          for (const [fund, amount] of Object.entries(
            document.fundAllocations || {},
          )) {
            totals.set(fund, (totals.get(fund) || 0) + amount);
          }
        }
      }
    }
    for (const refund of deposits.list()) {
      for (const part of refund.parts) {
        for (const p of part.portions) {
          if (p.year === year) {
            totals.set(p.fund, (totals.get(p.fund) || 0) - p.amountCents);
          }
        }
      }
    }
    return config.funds.map(f => ({
      key: f.key,
      name: f.name,
      spentCents: totals.get(f.key) || 0,
    }));
  }
  function financing() {
    const txs = transactions();
    const now = options.now?.() || new Date();
    const currentMonth = grantCalendarMonth(now);
    const coverage = new Map<string, number>();
    for (const link of links()) {
      coverage.set(
        link.transactionId,
        (coverage.get(link.transactionId) || 0) + link.amount,
      );
    }
    const payments = db
      .prepare('SELECT transaction_id,period FROM grant_payments')
      .all();
    return {
      version: Number(
        db
          .prepare(
            "SELECT COALESCE(MAX(id),0) AS version FROM audit WHERE action='transaction.financial-rule'",
          )
          .get()?.version,
      ),
      periods: grantSchedule(config, now).map(period => {
        const months = grantMonths(period.from, period.through);
        const selected = payments
          .filter(p => p.period === period.key)
          .map(p => txs.find(t => t.id === p.transaction_id))
          .filter((t): t is Transaction => !!t);
        const receivedCents = selected.reduce(
          (sum, t) => sum + t.amountCents,
          0,
        );
        const expectedCents = months.length * config.grantMonthlyCents;
        return {
          ...period,
          isUpcoming: period.from > currentMonth,
          months,
          expectedCents,
          receivedCents,
          remainingCents: expectedCents - receivedCents,
          transactionIds: selected.map(t => t.id),
          funds: config.funds.map(f => ({
            key: f.key,
            name: f.name,
            monthlyCents: f.monthlyCents,
            periodCents: f.monthlyCents * months.length,
          })),
        };
      }),
      fees: txs
        .filter(t => t.amountCents < 0)
        .map(transaction => ({
          transaction,
          allocation: feeAllocation(
            transaction,
            coverage.get(transaction.id) || 0,
          ),
          overridden: !!db
            .prepare('SELECT 1 FROM fee_overrides WHERE transaction_id=?')
            .get(transaction.id),
        }))
        .filter(row => row.allocation || row.overridden),
    };
  }
  function setFinancialRule(
    actor: User,
    transactionId: string,
    expected: Transaction,
    version: number,
    input: { period?: string | null; bankFee?: boolean },
  ) {
    if (actor.role !== 'admin') throw new Error('Adminrechte erforderlich');
    return atomic(() => {
      const transaction = transactions().find(t => t.id === transactionId);
      if (
        !transaction ||
        !sameTransaction(transaction, expected) ||
        version !== financing().version
      ) {
        throw new Error('Konflikt: Umsatz und Zuordnungen neu laden');
      }
      if ('period' in input) {
        if (
          input.period !== null &&
          overpayments.list().some(r => r.transactionId === transactionId)
        ) {
          throw new Error(
            'Überzahlungsrückzahlung kann nicht zugleich Stadtzuschuss sein',
          );
        }
        if (
          input.period !== null &&
          deposits.list().some(r => r.transactionId === transactionId)
        ) {
          throw new Error(
            'Pfandrückzahlung kann nicht zugleich Stadtzuschuss sein',
          );
        }
        if (
          input.period !== null &&
          (typeof input.period !== 'string' || transaction.amountCents <= 0)
        ) {
          throw new Error('Zuordnung des Zuschusses prüfen');
        }
        const period = financing().periods.find(p => p.key === input.period);
        if (input.period !== null && !period) {
          throw new Error('Finanzierungszeitraum fehlt');
        }
        const previous = db
          .prepare('SELECT period FROM grant_payments WHERE transaction_id=?')
          .get(transactionId);
        if (
          period &&
          period.receivedCents +
            (previous?.period === period.key ? 0 : transaction.amountCents) >
            period.expectedCents
        ) {
          throw new Error('Zuordnung überschreitet den Zuschuss des Zeitraums');
        }
        db.prepare('DELETE FROM grant_payments WHERE transaction_id=?').run(
          transactionId,
        );
        if (period) {
          db.prepare('INSERT INTO grant_payments VALUES(?,?)').run(
            transactionId,
            period.key,
          );
        }
      } else if (
        typeof input.bankFee === 'boolean' &&
        transaction.amountCents < 0 &&
        config.bankFees
      ) {
        deposits.protectPayment(transactionId);
        overpayments.protectPayment(transactionId);
        if (
          expenses.get(transactionId) ||
          repayments().some(row => row.transactionId === transactionId)
        ) {
          throw new Error('Zuordnung: Umsatz ist bereits eine Rückzahlung');
        }
        db.prepare(
          'INSERT INTO fee_overrides VALUES(?,?) ON CONFLICT(transaction_id) DO UPDATE SET is_fee=excluded.is_fee',
        ).run(transactionId, Number(input.bankFee));
      } else {
        throw new Error('Zuordnung prüfen');
      }
      audit(actor.id, 'transaction.financial-rule', transactionId, input);
    });
  }
  function moveFinancialRules(previousId: string, nextId: string) {
    expenses.move(previousId, nextId);
    deposits.move(previousId, nextId);
    overpayments.move(previousId, nextId);
    for (const table of ['grant_payments', 'fee_overrides', 'repayments']) {
      const previous = db
        .prepare(`SELECT * FROM ${table} WHERE transaction_id=?`)
        .get(previousId);
      if (!previous) continue;
      if (
        db.prepare(`SELECT 1 FROM ${table} WHERE transaction_id=?`).get(nextId)
      ) {
        throw new Error(
          'Konflikt: Finanzzuordnungen bei Importzusammenführung prüfen',
        );
      }
      db.prepare(
        `UPDATE ${table} SET transaction_id=? WHERE transaction_id=?`,
      ).run(nextId, previousId);
    }
  }
  function repayments(): Repayment[] {
    return db
      .prepare(
        'SELECT transaction_id AS transactionId,year,fund,amount AS amountCents FROM repayments',
      )
      .all() as Repayment[];
  }
  function bankAccount() {
    const txs = transactions();
    const opening = status('bank-opening-balance') as {
      amountCents: number;
      version: number;
      confirmedAt: string;
    } | null;
    const importedNetCents = txs.reduce(
      (sum, transaction) => sum + transaction.amountCents,
      0,
    );
    return {
      openingCents: opening?.amountCents ?? null,
      openingConfirmed: !!opening,
      version: opening?.version || 0,
      confirmedAt: opening?.confirmedAt || null,
      balanceCents: opening ? opening.amountCents + importedNetCents : null,
      importedNetCents,
      lastBookingDate:
        txs
          .map(transaction => transaction.date)
          .sort()
          .at(-1) || null,
      transactionCount: txs.length,
      signature: digest(
        JSON.stringify(
          txs
            .map(transaction => ({
              id: transaction.id,
              date: transaction.date,
              amountCents: transaction.amountCents,
            }))
            .sort((a, b) => a.id.localeCompare(b.id)),
        ),
      ),
      source: opening
        ? 'Bestätigter Anfangssaldo und gebuchte Bankumsätze'
        : 'Anfangssaldo noch nicht bestätigt',
    };
  }
  function setOpeningBalance(
    actor: User,
    amountCents: number,
    version: number,
    signature: string,
  ) {
    if (actor.role !== 'admin') throw new Error('Adminrechte erforderlich');
    return atomic(() => {
      const current = bankAccount();
      if (current.version !== version || current.signature !== signature) {
        throw new Error(
          'Konflikt: Bankumsätze oder Anfangssaldo wurden geändert. Bitte neu laden',
        );
      }
      const next = {
        amountCents: cents(amountCents),
        version: version + 1,
        confirmedAt: new Date().toISOString(),
      };
      status('bank-opening-balance', next);
      audit(actor.id, 'bank.opening-balance', 'account', {
        previousCents: current.openingCents,
        ...next,
      });
      return bankAccount();
    });
  }
  function accounts(year: number) {
    validateBudgetYear(year);
    const finance = financing();
    return virtualLedger(
      config,
      {
        documents: documents(false),
        transactions: transactions(),
        links: links(),
        periods: finance.periods,
        fees: finance.fees,
        repayments: repayments(),
        directExpenses: expenses.list(),
        depositRefunds: deposits.list(),
        overpaymentRefunds: overpayments.list(),
      },
      year,
      options.now?.() || new Date(),
    );
  }
  function ensureGeneralBudget(id: string) {
    const doc = get(id);
    if (
      !doc.assignment ||
      doc.assignment.kind === 'shared' ||
      (doc.assignment.kind !== 'general' &&
        doc.assignment.fund !== config.funds[4].key) ||
      !doc.fields.amountCents
    ) {
      return;
    }
    const year =
      doc.assignment.budgetYear ??
      Number(
        (
          doc.fields.date || grantCalendarMonth(options.now?.() || new Date())
        ).slice(0, 4),
      );
    const years = new Set([
      year,
      ...links()
        .filter(link => link.document === id)
        .map(link =>
          Number(
            transactions()
              .find(transaction => transaction.id === link.transactionId)!
              .date.slice(0, 4),
          ),
        ),
    ]);
    for (const fundingYear of years) {
      if (accounts(fundingYear).accounts[4].availableCents < 0) {
        throw new Error(
          'Zuordnung: AG Allgemein hat nicht genug verfügbares Guthaben; anderen Kostenträger wählen',
        );
      }
    }
  }
  function retryExtraction(actor: User, id: string, version: number) {
    return atomic(() => {
      const doc = get(id);
      authorized(actor, doc);
      if (doc.version !== version) throw new Error('Konflikt: Beleg neu laden');
      if (doc.published || links().some(link => link.document === id)) {
        throw new Error(
          'Beleg bereits verknüpft; Rechnungsdaten manuell prüfen',
        );
      }
      db.prepare(
        "UPDATE documents SET fields='{}',text='',state='pending',error=NULL,version=version+1 WHERE id=?",
      ).run(id);
      db.prepare(
        'INSERT INTO jobs(document) VALUES(?) ON CONFLICT(document) DO UPDATE SET attempts=0,available=0,lease=0',
      ).run(id);
      audit(actor.id, 'document.reextract', id, { previousFields: doc.fields });
    });
  }
  function linkBatch(
    actor: User,
    transactionId: string,
    expected: Transaction,
    items: { id: string; version: number }[],
  ) {
    return atomic(() => {
      const transaction = transactions().find(row => row.id === transactionId);
      if (!transaction || !sameTransaction(transaction, expected)) {
        throw new Error('Konflikt: Umsatz neu laden');
      }
      if (
        !items.length ||
        items.length > 100 ||
        new Set(items.map(item => item.id)).size !== items.length
      ) {
        throw new Error('Stapel: Belegauswahl prüfen');
      }
      const selected = items.map(item => ({ ...item, doc: get(item.id) }));
      if (
        selected.some(item => links().some(link => link.document === item.id))
      ) {
        throw new Error(
          'Zuordnung: Mindestens ein Beleg ist bereits verknüpft. Bestehende Zuordnung zuerst aufheben',
        );
      }
      if (
        selected.reduce(
          (sum, item) => sum + (item.doc.fields.amountCents || 0),
          0,
        ) !== -transaction.amountCents
      ) {
        throw new Error(
          'Betrag: Summe der Rechnungen entspricht nicht dem Buchungsbetrag',
        );
      }
      if (expenses.get(transactionId)?.basis.kind === 'pending') {
        expenses.fulfillPending(
          actor,
          transactionId,
          selected.map(({ doc }) =>
            doc.assignment?.kind === 'general'
              ? config.funds[4].key
              : doc.assignment?.kind === 'shared'
                ? ''
                : doc.assignment?.fund || '',
          ),
        );
      }
      for (const item of selected) {
        link(actor, item.id, item.version, [
          { transactionId, amount: item.doc.fields.amountCents! },
        ]);
      }
    });
  }
  function correctDocuments(
    actor: User,
    action: 'reset' | 'delete' | 'restore',
    items: { id: string; version: number }[],
  ) {
    return atomic(() => {
      if (
        !['reset', 'delete', 'restore'].includes(action) ||
        !items.length ||
        items.length > 100 ||
        new Set(items.map(item => item.id)).size !== items.length
      ) {
        throw new Error('Zuordnung: Korrektur und Belegauswahl prüfen');
      }
      for (const item of items) {
        const doc = get(item.id, action === 'restore');
        authorized(actor, doc);
        if (doc.version !== item.version) {
          throw new Error('Konflikt: Beleg neu laden');
        }
        deposits.protectDocument(doc.id);
        overpayments.protectDocument(doc.id);
        if (doc.published) {
          throw new Error(
            'Zuordnung: Bereits veröffentlichte Belege in Actual korrigieren',
          );
        }
        const trashed = !!db
          .prepare('SELECT document FROM document_trash WHERE document=?')
          .get(item.id);
        if ((action === 'restore') !== trashed) {
          throw new Error('Konflikt: Papierkorb neu laden');
        }
        const previousLinks = links().filter(link => link.document === item.id);
        db.prepare('DELETE FROM links WHERE document=?').run(item.id);
        db.prepare(
          'UPDATE documents SET assignment=NULL,version=version+1 WHERE id=?',
        ).run(item.id);
        if (action === 'delete') {
          db.prepare('INSERT INTO document_trash VALUES(?,?)').run(
            item.id,
            new Date().toISOString(),
          );
          db.prepare('DELETE FROM jobs WHERE document=?').run(item.id);
        } else if (action === 'restore') {
          db.prepare('DELETE FROM document_trash WHERE document=?').run(
            item.id,
          );
          db.prepare('UPDATE documents SET state=?,error=NULL WHERE id=?').run(
            doc.fields.amountCents ? 'review' : 'pending',
            item.id,
          );
          if (!doc.fields.amountCents) {
            db.prepare('INSERT OR IGNORE INTO jobs(document) VALUES(?)').run(
              item.id,
            );
          }
        } else if (doc.state === 'budget-blocked') {
          db.prepare(
            "UPDATE documents SET state='review',error=NULL WHERE id=?",
          ).run(item.id);
        }
        audit(actor.id, `document.${action}`, item.id, {
          previousAssignment: doc.assignment,
          previousLinks,
          originalHash: doc.hash,
        });
      }
    });
  }
  function recordRepayment(
    actor: User,
    transactionId: string,
    expected: Transaction,
    year: number,
    parts: { fund: string; amountCents: number }[],
  ) {
    if (actor.role !== 'admin') throw new Error('Adminrechte erforderlich');
    return atomic(() => {
      const transaction = transactions().find(row => row.id === transactionId);
      if (!transaction || !sameTransaction(transaction, expected)) {
        throw new Error('Konflikt: Umsatz neu laden');
      }
      if (
        expenses.get(transactionId) ||
        links().some(link => link.transactionId === transactionId) ||
        repayments().some(row => row.transactionId === transactionId) ||
        feeAllocation(transaction)
      ) {
        throw new Error('Zuordnung: Umsatz ist bereits zugeordnet');
      }
      if (
        !parts.length ||
        new Set(parts.map(part => part.fund)).size !== parts.length ||
        parts.reduce((sum, part) => sum + cents(part.amountCents), 0) !==
          -transaction.amountCents ||
        parts.some(part => part.amountCents <= 0)
      ) {
        throw new Error(
          'Betrag: Rückzahlungsanteile müssen dem tatsächlichen Umsatz entsprechen',
        );
      }
      const balances = accounts(year);
      if (year >= Number(transaction.date.slice(0, 4))) {
        throw new Error(
          'Zuordnung: Rückzahlung betrifft ein abgeschlossenes Vorjahr',
        );
      }
      for (const part of parts) {
        const fund = balances.accounts.find(fund => fund.key === part.fund);
        if (!fund || part.amountCents > fund.repaymentOutstandingCents) {
          throw new Error(
            'Betrag: Rückzahlung übersteigt den offenen Jahresbetrag',
          );
        }
        db.prepare('INSERT INTO repayments VALUES(?,?,?,?)').run(
          transactionId,
          year,
          part.fund,
          part.amountCents,
        );
      }
      audit(actor.id, 'year.repayment', transactionId, { year, parts });
    });
  }
  const overpayments = overpaymentRegister({
    db,
    atomic,
    audit,
    transactions,
    documents: () => documents(false),
    links,
    isFee: tx => !!feeAllocation(tx),
    incomeUsed: id =>
      !!db
        .prepare('SELECT 1 FROM grant_payments WHERE transaction_id=?')
        .get(id) || deposits.list().some(r => r.transactionId === id),
  });
  const deposits = depositRegister(
    {
      db,
      atomic,
      audit,
      documents: () => documents(false),
      transactions,
      links,
      isFee: tx => !!feeAllocation(tx),
      incomeUsed: id => overpayments.list().some(r => r.transactionId === id),
    },
    config,
  );
  const expenses = expenseRegister(
    {
      db,
      atomic,
      audit,
      transactions,
      links,
      repayments,
      isFee: transaction => !!feeAllocation(transaction),
      users,
      available: (year, fund) =>
        accounts(year).accounts.find(f => f.key === fund)?.availableCents || 0,
    },
    config,
  );
  return {
    db,
    expenseBases: expenses.bases,
    directExpenses: expenses.list,
    addExpenseBasis: expenses.addBasis,
    assignDirectExpense: expenses.assign,
    assignPendingExpense: expenses.assignPending,
    depositClaims: deposits.claims,
    depositRefunds: deposits.list,
    overpaymentRefunds: overpayments.list,
    overpaymentSources: overpayments.sources,
    recordOverpaymentRefund: overpayments.record,
    removeOverpaymentRefund: overpayments.remove,
    recordDepositRefund: deposits.record,
    removeDepositRefund: deposits.remove,
    removeDirectExpense: expenses.remove,
    atomic,
    audit,
    users,
    addUser,
    addUserHash,
    login,
    session,
    logout: (token: string) =>
      db.prepare('DELETE FROM sessions WHERE hash=?').run(digest(token)),
    get,
    documents,
    upload,
    update,
    importTransactions,
    transactions,
    link,
    links,
    status,
    snapshot,
    report,
    fundingCheck,
    accounts,
    bankAccount,
    setOpeningBalance,
    repayments,
    recordRepayment,
    retryExtraction,
    linkBatch,
    correctDocuments,
    fundExpenses,
    financing,
    setFinancialRule,
    moveFinancialRules,
    claimJob,
    finishJob,
    blob: (id: string) => {
      const row = db.prepare('SELECT blob FROM documents WHERE id=?').get(id);
      if (!row) throw new Error('Beleg nicht gefunden');
      return Buffer.from(row.blob as Uint8Array);
    },
    auditLog: () =>
      db.prepare('SELECT * FROM audit ORDER BY id DESC LIMIT 500').all(),
  };
}
export type Store = ReturnType<typeof createStore>;
export function digest(data: string | Buffer): string {
  return createHash('sha256').update(data).digest('hex');
}
