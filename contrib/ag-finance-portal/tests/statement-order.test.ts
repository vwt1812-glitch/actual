import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { bankFileService } from '../src/bank-file-service.ts';
import { fileDecisions, parseSparkasseCSV } from '../src/bank-files.ts';
import type { Config, User } from '../src/domain.ts';
import { statementPositions } from '../src/statement-order.ts';
import { createStore } from '../src/store.ts';
import { sortTransactionsNewestFirst } from '../src/transaction-order.ts';

function csv(rows: [string, string, string][]) {
  return Buffer.from(
    'Auftragskonto;Buchungstag;Valutadatum;Begünstigter/Zahlungspflichtiger;Verwendungszweck;Kontonummer/IBAN;Betrag;Währung;Bankreferenz\n' +
      rows
        .map(
          ([date, amount, reference]) =>
            `DE02120300000000202051;${date};${date};Example ${reference};Synthetic statement;DE00000000000000000000;${amount};EUR;${reference}`,
        )
        .join('\n'),
  );
}
void test('statement direction normalizes while the original duplicate-detection keys stay unchanged', () => {
  const file = parseSparkasseCSV(
    csv([
      ['28.12.2026', '-1,00', 'SIM-A'],
      ['27.12.2026', '-2,00', 'SIM-B'],
    ]),
  );
  const original = JSON.stringify(file);
  const keys = fileDecisions(file, [], new Map()).map(row => row.key);
  assert.deepEqual([...statementPositions(file).keys()], keys);
  assert.deepEqual(
    [...statementPositions({ ...file, rows: [...file.rows].reverse() }).keys()],
    keys,
  );
  assert.equal(JSON.stringify(file), original);
  const repeated = {
    ...file,
    rows: [
      { ...file.rows[0], reference: undefined },
      { ...file.rows[0], reference: undefined },
      file.rows[1],
    ],
  };
  const positions = statementPositions(repeated);
  assert.equal(positions.size, 3);
  assert.deepEqual(
    [...positions.keys()].slice(0, 2).map(key => key.slice(-2)),
    [':1', ':2'],
  );
});

void test('confirmed overlapping imports refresh only display positions; previews and snapshot reads cannot rewrite transactions or read statement BLOBs', async () => {
  const config = JSON.parse(
    readFileSync(new URL('../config.example.json', import.meta.url), 'utf8'),
  ) as Config;
  delete config.actual;
  const directory = mkdtempSync(join(tmpdir(), 'ag-statement-order-'));
  const store = createStore(join(directory, 'test.sqlite'), config);
  try {
    const id = store.addUser(
      'Synthetic admin',
      'admin',
      'groupA',
      'synthetic-password-for-order',
    );
    const actor = store.users().find(user => user.id === id) as User;
    const service = bankFileService(store, config);
    const first = await service.upload(
      actor,
      'first.csv',
      csv([
        ['28.12.2026', '-1,00', 'SIM-A'],
        ['27.12.2026', '-2,00', 'SIM-B'],
      ]),
    );
    await service.commit(actor, first.id, first.version, first.signature, []);
    const before = JSON.stringify(store.transactions());
    const originalPositions = store
      .snapshot()
      .transactions.map(row => [row.id, row.statementOrder]);
    const next = await service.upload(
      actor,
      'next.csv',
      csv([
        ['28.12.2026', '-3,00', 'SIM-C'],
        ['28.12.2026', '-1,00', 'SIM-A'],
      ]),
    );
    assert.deepEqual(
      store.snapshot().transactions.map(row => [row.id, row.statementOrder]),
      originalPositions,
    );
    assert.equal(JSON.stringify(store.transactions()), before);
    await service.commit(actor, next.id, next.version, next.signature, []);
    const persisted = JSON.stringify(store.transactions());
    const writes = store.db.prepare('SELECT total_changes() n').get()?.n;
    const prepare = store.db.prepare.bind(store.db);
    store.db.prepare = ((sql: string) => {
      assert(
        !/\bblob\b/i.test(sql),
        'display order must not load original files',
      );
      return prepare(sql);
    }) as typeof store.db.prepare;
    const display = sortTransactionsNewestFirst(store.snapshot().transactions);
    assert.deepEqual(
      display.map(row => row.payee),
      ['Example SIM-C', 'Example SIM-A', 'Example SIM-B'],
    );
    assert.equal(display.length, 3);
    assert.equal(
      display.reduce((sum, row) => sum + row.amountCents, 0),
      -600,
    );
    assert.equal(store.db.prepare('SELECT total_changes() n').get()?.n, writes);
    assert.equal(JSON.stringify(store.transactions()), persisted);
    assert(store.transactions().every(row => row.statementOrder === undefined));
  } finally {
    store.db.close();
    rmSync(directory, { recursive: true, force: true });
  }
});
