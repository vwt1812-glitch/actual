import { randomUUID } from 'node:crypto';

import { withActual } from './api-session.ts';
import {
  fileDecisions,
  hash,
  parseSparkasseCSV,
  parseSparkassePDF,
} from './bank-files.ts';
import type { BankFile, BankRow, Decision } from './bank-files.ts';
import { normalize } from './domain.ts';
import type { Config, Transaction, User } from './domain.ts';
import type { Store } from './store.ts';
import { extractLocal } from './workers.ts';

export type Resolution = {
  key: string;
  action: 'new' | 'existing' | 'skip';
  transactionId?: string;
};
export type BookingClient = {
  list: () => Promise<Transaction[]>;
  add: (row: BankRow, key: string) => Promise<void>;
  sync: () => Promise<unknown>;
};
type ClientSession = <T>(
  operation: (client: BookingClient) => Promise<T>,
) => Promise<T>;
type Batch = {
  id: string;
  filename: string;
  hash: string;
  file: BankFile;
  state: string;
  version: number;
  result: unknown;
};
type Entry = {
  key: string;
  row: BankRow;
  transactionId: string;
  state: string;
};
export function bankFileService(
  store: Store,
  config: Config,
  options: {
    extract?: (data: Buffer, mime: string) => Promise<string>;
    client?: ClientSession;
  } = {},
) {
  store.db.exec(`
    CREATE TABLE IF NOT EXISTS bank_file_batches(id TEXT PRIMARY KEY,filename TEXT NOT NULL,hash TEXT NOT NULL UNIQUE,data TEXT NOT NULL,state TEXT NOT NULL DEFAULT 'preview',version INTEGER NOT NULL DEFAULT 1,result TEXT,blob BLOB NOT NULL,created_by TEXT NOT NULL,created_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS bank_file_entries(key TEXT PRIMARY KEY,account TEXT NOT NULL,data TEXT NOT NULL,transaction_id TEXT NOT NULL,state TEXT NOT NULL,actor TEXT NOT NULL);
  `);
  let posting = false;
  function admin(actor: User) {
    if (actor.role !== 'admin') throw new Error('Adminrechte erforderlich');
  }
  function batch(id: string): Batch {
    const row = store.db
      .prepare(
        'SELECT id,filename,hash,data,state,version,result FROM bank_file_batches WHERE id=?',
      )
      .get(id);
    if (!row) throw new Error('Import nicht gefunden');
    return {
      id: String(row.id),
      filename: String(row.filename),
      hash: String(row.hash),
      file: JSON.parse(String(row.data)),
      state: String(row.state),
      version: Number(row.version),
      result: row.result ? JSON.parse(String(row.result)) : null,
    };
  }
  function entries(): Entry[] {
    return store.db
      .prepare('SELECT * FROM bank_file_entries')
      .all()
      .map(row => ({
        key: String(row.key),
        row: JSON.parse(String(row.data)),
        transactionId: String(row.transaction_id),
        state: String(row.state),
      }));
  }
  function known() {
    return new Map(entries().map(entry => [entry.key, entry.transactionId]));
  }
  function targetAccount(file: BankFile) {
    return (
      config.actual?.accountId || `statement:${hash(file.account).slice(0, 20)}`
    );
  }
  function checkAccount(file: BankFile) {
    const expected =
      config.actual?.statementAccount || store.status('bank-file-account');
    if (expected && normalize(String(expected)) !== file.account) {
      throw new Error(
        'Import gehört zu einem anderen Konto. Kein Umsatz wurde gebucht.',
      );
    }
  }
  function preview(id: string) {
    const item = batch(id);
    checkAccount(item.file);
    const existing = store
      .transactions()
      .filter(
        transaction =>
          !transaction.account ||
          transaction.account === targetAccount(item.file),
      );
    const decisions = fileDecisions(item.file, existing, known());
    const recorded = entries();
    for (const decision of decisions) {
      const previous = recorded.find(entry => entry.key === decision.key);
      if (
        previous &&
        (previous.row.amountCents !== decision.row.amountCents ||
          previous.row.date !== decision.row.date)
      ) {
        throw new Error(
          'Import: Dieselbe Bankreferenz enthält geänderte Buchungsdaten. Bitte manuell prüfen; keine doppelte Buchung angelegt.',
        );
      }
    }
    return {
      ...item,
      accountLabel: `…${item.file.account.slice(-4)}`,
      decisions,
      counts: {
        new: decisions.filter(row => row.status === 'new').length,
        duplicate: decisions.filter(row => row.status === 'duplicate').length,
        review: decisions.filter(row => row.status === 'review').length,
      },
      actualEnabled:
        !!config.actual && process.env.PORTAL_ENABLE_FILE_BOOKING === '1',
      pending: recorded
        .filter(entry => entry.state !== 'complete')
        .map(entry => ({
          ...entry,
          candidates: store.status(`bank-file-review:${entry.key}`) || [],
        })),
    };
  }
  async function upload(actor: User, filename: string, data: Buffer) {
    admin(actor);
    if (
      !data.length ||
      data.length > 10 * 1024 * 1024 ||
      !filename ||
      filename.length > 180 ||
      /[/\\]/.test(filename)
    ) {
      throw new Error('Importdatei: Name oder Größe prüfen (maximal 10 MB)');
    }
    const digest = hash(data);
    const old = store.db
      .prepare('SELECT id FROM bank_file_batches WHERE hash=?')
      .get(digest);
    if (old) return preview(String(old.id));
    let file: BankFile;
    if (data.subarray(0, 5).toString() === '%PDF-') {
      file = parseSparkassePDF(
        await (options.extract || extractLocal)(data, 'application/pdf'),
      );
    } else if (/\.csv$/i.test(filename)) {
      file = parseSparkasseCSV(data);
    } else {
      throw new Error('Importdatei muss ein CSV-Export oder ein PDF sein');
    }
    checkAccount(file);
    return store.atomic(() => {
      const duplicate = store.db
        .prepare('SELECT id FROM bank_file_batches WHERE hash=?')
        .get(digest);
      if (duplicate) return preview(String(duplicate.id));
      const total = Number(
        store.db
          .prepare(
            'SELECT COALESCE(SUM(length(blob)),0) AS size FROM bank_file_batches',
          )
          .get()?.size,
      );
      if (total + data.length > 512 * 1024 * 1024) {
        throw new Error('Importdatei-Speicher ist voll');
      }
      const id = randomUUID();
      store.db
        .prepare(
          'INSERT INTO bank_file_batches(id,filename,hash,data,blob,created_by,created_at) VALUES(?,?,?,?,?,?,?)',
        )
        .run(
          id,
          filename,
          digest,
          JSON.stringify(file),
          data,
          actor.id,
          new Date().toISOString(),
        );
      store.audit(actor.id, 'bank-file.upload', id, {
        filename,
        hash: digest,
        rows: file.rows.length,
        format: file.format,
      });
      return preview(id);
    });
  }
  function signature(decisions: Decision[]) {
    return hash(
      JSON.stringify(
        decisions.map(row => [
          row.key,
          row.status,
          row.transactionId,
          row.candidates,
        ]),
      ),
    );
  }
  function describe(id: string) {
    const result = preview(id);
    return { ...result, signature: signature(result.decisions) };
  }
  function persist(
    actor: User,
    id: string,
    version: number,
    expectedSignature: string,
    resolutions: Resolution[],
  ) {
    return store.atomic(() => {
      const current = describe(id);
      if (current.state === 'committed') return current;
      if (
        current.version !== version ||
        current.signature !== expectedSignature
      ) {
        throw new Error(
          'Konflikt: Importvorschau hat sich geändert. Bitte neu laden.',
        );
      }
      const choices = new Map(resolutions.map(choice => [choice.key, choice]));
      if (choices.size !== resolutions.length) {
        throw new Error('Importentscheidung mehrfach vorhanden');
      }
      checkAccount(current.file);
      const used = new Set<string>();
      let added = 0,
        duplicates = 0,
        skipped = 0;
      for (const decision of current.decisions) {
        const choice = choices.get(decision.key);
        if (decision.status === 'review' && !choice) {
          throw new Error(
            'Import: Unklare oder aus PDF erkannte Zeilen müssen geprüft werden',
          );
        }
        if (choice && !['new', 'existing', 'skip'].includes(choice.action)) {
          throw new Error('Importentscheidung ungültig');
        }
        if (choice?.action === 'skip') {
          skipped++;
          continue;
        }
        const existingEntry = store.db
          .prepare('SELECT transaction_id FROM bank_file_entries WHERE key=?')
          .get(decision.key);
        if (existingEntry) {
          duplicates++;
          continue;
        }
        let transactionId = decision.transactionId;
        if (choice?.action === 'existing') {
          transactionId = choice.transactionId;
          const transaction = store
            .transactions()
            .find(transaction => transaction.id === transactionId);
          if (
            !transaction ||
            transaction.amountCents !== decision.row.amountCents ||
            (transaction.account &&
              transaction.account !== targetAccount(current.file))
          ) {
            throw new Error(
              'Import: Gewählte vorhandene Buchung passt nicht zum Betrag oder Konto',
            );
          }
        } else if (choice?.action === 'new') {
          transactionId = undefined;
        }
        if (transactionId && used.has(transactionId)) {
          throw new Error(
            'Import: Eine vorhandene Buchung darf nicht mehreren Zeilen zugeordnet werden',
          );
        }
        if (transactionId) {
          used.add(transactionId);
          duplicates++;
        } else {
          transactionId = `bank-file:${hash(decision.key).slice(0, 40)}`;
          store.importTransactions(actor.id, [
            {
              ...decision.row,
              id: transactionId,
              account: targetAccount(current.file),
              importedId: decision.key,
            },
          ]);
          added++;
        }
        const needsPosting =
          transactionId.startsWith('bank-file:') ||
          transactionId.startsWith('csv:');
        store.db
          .prepare(
            'INSERT INTO bank_file_entries(key,account,data,transaction_id,state,actor) VALUES(?,?,?,?,?,?)',
          )
          .run(
            decision.key,
            current.file.account,
            JSON.stringify(decision.row),
            transactionId,
            needsPosting ? 'pending' : 'complete',
            actor.id,
          );
      }
      if (!store.status('bank-file-account')) {
        store.status('bank-file-account', current.file.account);
      }
      const result = { added, duplicates, skipped };
      store.db
        .prepare(
          "UPDATE bank_file_batches SET state='committed',version=version+1,result=? WHERE id=?",
        )
        .run(JSON.stringify(result), id);
      store.audit(actor.id, 'bank-file.commit', id, result);
      return describe(id);
    });
  }
  async function realClient<T>(
    operation: (client: BookingClient) => Promise<T>,
  ): Promise<T> {
    return withActual(config, async api => {
      const settings = config.actual;
      if (!settings) throw new Error('Actual-Anbindung fehlt');
      const payees = new Map(
        (await api.getPayees()).map(payee => [payee.id, payee.name]),
      );
      return operation({
        list: async () => {
          const transactions = await api.getTransactions(
            settings.accountId,
            '1900-01-01',
            '2100-12-31',
          );
          return transactions
            .filter(transaction => !transaction.is_child)
            .map(transaction => {
              store.status(`actual-source:${transaction.id}`, transaction);
              return {
                id: transaction.id,
                account: transaction.account,
                date: transaction.date,
                amountCents: transaction.amount,
                payee:
                  payees.get(transaction.payee || '') ||
                  transaction.imported_payee ||
                  '',
                notes: transaction.notes || '',
                importedId: transaction.imported_id || undefined,
              };
            });
        },
        add: async (row, key) => {
          await api.addTransactions(
            settings.accountId,
            [
              {
                date: row.date,
                amount: row.amountCents,
                payee_name: row.payee || 'Sparkassen-Umsatz',
                imported_payee: row.payee,
                notes: row.notes,
                imported_id: key,
                cleared: true,
              },
            ],
            { learnCategories: false, runTransfers: false },
          );
        },
        sync: () => api.sync(),
      });
    });
  }
  function reconcile(entry: Entry, transaction: Transaction) {
    store.atomic(() => {
      store.importTransactions('bank-file-sync', [transaction]);
      if (entry.transactionId !== transaction.id) {
        const linked = store
          .links()
          .filter(link => link.transactionId === entry.transactionId);
        for (const link of linked) {
          if (
            store
              .links()
              .some(
                other =>
                  other.document === link.document &&
                  other.transactionId === transaction.id,
              )
          ) {
            throw new Error(
              'Konflikt: Beleg ist mit beiden Buchungen verbunden. Bitte prüfen.',
            );
          }
        }
        store.db
          .prepare('UPDATE links SET transaction_id=? WHERE transaction_id=?')
          .run(transaction.id, entry.transactionId);
        store.db
          .prepare(
            'UPDATE bank_file_entries SET transaction_id=? WHERE transaction_id=?',
          )
          .run(transaction.id, entry.transactionId);
        if (
          entry.transactionId.startsWith('bank-file:') ||
          entry.transactionId.startsWith('csv:')
        ) {
          store.moveFinancialRules(entry.transactionId, transaction.id);
          store.db
            .prepare('DELETE FROM transactions WHERE id=?')
            .run(entry.transactionId);
        }
      }
      store.db
        .prepare("UPDATE bank_file_entries SET state='complete' WHERE key=?")
        .run(entry.key);
      store.audit('bank-file-sync', 'bank-file.posted', entry.key, {
        transactionId: transaction.id,
      });
    });
  }
  async function postPending() {
    if (posting) {
      return {
        state: 'running',
        message:
          'Eine Buchungsübertragung läuft bereits; bereits übernommene Umsätze werden wiedererkannt.',
      };
    }
    if (
      !options.client &&
      (!config.actual || process.env.PORTAL_ENABLE_FILE_BOOKING !== '1')
    ) {
      return {
        state: 'local',
        message: config.actual
          ? 'Im Portal erfasst. Übertragung an Actual ist noch nicht eingerichtet.'
          : 'Im Portal gebucht. Die lokale Kontobuchhaltung ist aktualisiert.',
      };
    }
    const account = store.status('bank-file-account');
    if (
      !options.client &&
      (!config.actual?.statementAccount ||
        normalize(config.actual.statementAccount) !== account)
    ) {
      throw new Error(
        'Import: Das Exportkonto muss vor der Actual-Übertragung privat als statementAccount konfiguriert werden.',
      );
    }
    posting = true;
    try {
      let posted = 0,
        review = 0;
      await (options.client || realClient)(async client => {
        await client.sync();
        let remote = await client.list();
        for (const entry of entries().filter(
          entry => entry.state !== 'complete',
        )) {
          const byId = remote.filter(
            transaction => transaction.importedId === entry.key,
          );
          if (byId.length > 1) {
            throw new Error(
              'Import: Mehrere Actual-Buchungen tragen denselben Importschlüssel. Bitte manuell prüfen.',
            );
          }
          if (byId.length === 1) {
            reconcile(entry, byId[0]);
            posted++;
            continue;
          }
          const taken = new Set(
            entries()
              .filter(
                other => other.key !== entry.key && other.state === 'complete',
              )
              .map(other => other.transactionId),
          );
          const available = remote.filter(
            transaction =>
              !taken.has(transaction.id) &&
              (!transaction.importedId?.startsWith('ag-file:') ||
                transaction.importedId === entry.key),
          );
          const file: BankFile = {
            account: String(account),
            format: 'csv',
            rows: [entry.row],
            warnings: [],
          };
          const match = fileDecisions(file, available, new Map())[0];
          if (match.status === 'duplicate' && match.transactionId) {
            const transaction = remote.find(
              transaction => transaction.id === match.transactionId,
            );
            if (transaction) {
              reconcile(entry, transaction);
              posted++;
              continue;
            }
          }
          if (match.status === 'review' && entry.state !== 'approved-new') {
            store.db
              .prepare(
                "UPDATE bank_file_entries SET state='review' WHERE key=?",
              )
              .run(entry.key);
            store.status(
              `bank-file-review:${entry.key}`,
              available.filter(transaction =>
                match.candidates.includes(transaction.id),
              ),
            );
            review++;
            continue;
          }
          // A persisted key plus a fresh read before every add protects retries,
          // including a crash after Actual accepted a row but before local acknowledgement.
          await client.add(entry.row, entry.key);
          await client.sync();
          remote = await client.list();
          const created = remote.filter(
            transaction => transaction.importedId === entry.key,
          );
          if (created.length !== 1) {
            throw new Error(
              'Import: Actual-Bestätigung fehlt. Erneut versuchen; bereits übernommene Umsätze werden vorher abgeglichen.',
            );
          }
          reconcile(entry, created[0]);
          posted++;
        }
      });
      return {
        state: review ? 'review' : 'complete',
        posted,
        review,
        message: review
          ? 'Einige Actual-Treffer müssen manuell geprüft werden.'
          : 'Buchungsübertragung abgeschlossen.',
      };
    } finally {
      posting = false;
    }
  }
  async function commit(
    actor: User,
    id: string,
    version: number,
    expectedSignature: string,
    resolutions: Resolution[],
  ) {
    admin(actor);
    if (!Array.isArray(resolutions) || resolutions.length > 10000) {
      throw new Error('Importentscheidungen prüfen');
    }
    const result = persist(actor, id, version, expectedSignature, resolutions);
    try {
      return { ...result, posting: await postPending() };
    } catch (error) {
      return {
        ...result,
        posting: {
          state: 'error',
          message:
            error instanceof Error && error.message.startsWith('Import:')
              ? `Im Portal gespeichert. ${error.message}`
              : 'Im Portal gespeichert; Actual-Übertragung unterbrochen. Prüfen und erneut versuchen. Es wird nicht blind erneut gebucht.',
        },
      };
    }
  }
  async function retry(actor: User) {
    admin(actor);
    return postPending();
  }
  async function resolve(
    actor: User,
    key: string,
    action: 'new' | 'existing',
    transactionId?: string,
  ) {
    admin(actor);
    if (posting) throw new Error('Import: Übertragung läuft bereits');
    const entry = entries().find(
      entry => entry.key === key && entry.state === 'review',
    );
    if (!entry) throw new Error('Import: Kein offener Prüffall gefunden');
    if (action === 'new') {
      store.db
        .prepare(
          "UPDATE bank_file_entries SET state='approved-new' WHERE key=?",
        )
        .run(key);
      store.audit(actor.id, 'bank-file.review-new', key, {});
      return postPending();
    }
    if (action !== 'existing' || !transactionId) {
      throw new Error('Importentscheidung prüfen');
    }
    if (!options.client && process.env.PORTAL_ENABLE_FILE_BOOKING !== '1') {
      throw new Error('Import: Actual-Übertragung ist nicht aktiviert');
    }
    await (options.client || realClient)(async client => {
      const transaction = (await client.list()).find(
        transaction => transaction.id === transactionId,
      );
      if (!transaction || transaction.amountCents !== entry.row.amountCents) {
        throw new Error(
          'Import: Gewählte Actual-Buchung passt nicht zum Betrag',
        );
      }
      reconcile(entry, transaction);
      store.audit(actor.id, 'bank-file.review-existing', key, {
        transactionId,
      });
    });
    return {
      state: 'complete',
      message:
        'Vorhandene Actual-Buchung zugeordnet; keine neue Buchung erzeugt.',
    };
  }
  return {
    upload: async (actor: User, filename: string, data: Buffer) => {
      const item = await upload(actor, filename, data);
      return describe(item.id);
    },
    preview: describe,
    commit,
    retry,
    resolve,
    history: () =>
      store.db
        .prepare(
          'SELECT id,filename,state,created_at AS createdAt,result FROM bank_file_batches ORDER BY created_at DESC LIMIT 50',
        )
        .all(),
    entries,
  };
}
