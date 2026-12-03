import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import * as actual from '@actual-app/api';

import { bankFileService } from '../src/bank-file-service.ts';
import type { Config, User } from '../src/domain.ts';
import { createStore } from '../src/store.ts';

void test('file upload really books into an isolated Actual budget and overlapping imports stay idempotent', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'ag-actual-file-integration-'));
  const config: Config = JSON.parse(
    readFileSync(new URL('../config.example.json', import.meta.url), 'utf8'),
  );
  const store = createStore(join(directory, 'portal.sqlite'), config);
  const id = store.addUser(
    'Sim Admin',
    'admin',
    'groupA',
    'simulated-password-001',
  );
  const actor = store.users().find(user => user.id === id) as User;
  const actualDirectory = join(directory, 'actual');
  mkdirSync(actualDirectory);
  try {
    // Explicit isolated data directory, no serverURL, token, password or bank connection.
    const runtime = await actual.init({
      dataDir: actualDirectory,
      verbose: false,
    });
    await runtime.send('api/start-import', {
      budgetName: 'Synthetic bank-file integration',
    });
    const accountId = await actual.createAccount({
      name: 'Simulated Sparkasse',
    });
    const service = bankFileService(store, config, {
      client: async operation =>
        operation({
          list: async () => {
            const payees = new Map(
              (await actual.getPayees()).map(payee => [payee.id, payee.name]),
            );
            return (
              await actual.getTransactions(
                accountId,
                '2026-01-01',
                '2026-12-31',
              )
            )
              .filter(transaction => !transaction.is_child)
              .map(transaction => ({
                id: transaction.id,
                account: transaction.account,
                date: transaction.date,
                amountCents: transaction.amount,
                payee: payees.get(transaction.payee || '') || '',
                notes: transaction.notes || '',
                importedId: transaction.imported_id || undefined,
              }));
          },
          add: async (row, key) => {
            await actual.addTransactions(
              accountId,
              [
                {
                  date: row.date,
                  amount: row.amountCents,
                  payee_name: row.payee,
                  notes: row.notes,
                  imported_id: key,
                  cleared: true,
                },
              ],
              { learnCategories: false, runTransfers: false },
            );
          },
          // Offline ledger integration only. Transport/retry behavior is exercised
          // by the separate interrupted-sync tests with a simulated server.
          sync: async () => undefined,
        }),
    });
    const header =
      'Auftragskonto;Buchungstag;Betrag;Begünstigter/Zahlungspflichtiger;Verwendungszweck;Währung\n';
    const row = 'DE02120300000000202051;01.12.2026;-12,34;Demo;SIM-1;EUR\n';
    const first = await service.upload(
      actor,
      'first.csv',
      Buffer.from(header + row + row),
    );
    await service.commit(actor, first.id, first.version, first.signature, []);
    const overlap = await service.upload(
      actor,
      'overlap.csv',
      Buffer.from(
        header +
          row +
          row +
          'DE02120300000000202051;02.12.2026;-20,00;Demo;SIM-2;EUR\n',
      ),
    );
    await service.commit(
      actor,
      overlap.id,
      overlap.version,
      overlap.signature,
      [],
    );
    await service.retry(actor);
    const transactions = (
      await actual.getTransactions(accountId, '2026-01-01', '2026-12-31')
    ).filter(transaction => !transaction.is_child);
    assert.equal(transactions.length, 3);
    assert.equal(
      transactions.reduce((sum, transaction) => sum + transaction.amount, 0),
      -4468,
    );
    assert.equal(
      new Set(transactions.map(transaction => transaction.imported_id)).size,
      3,
    );
    assert.equal(store.transactions().length, 3);
    assert.ok(service.entries().every(entry => entry.state === 'complete'));
  } finally {
    await actual.shutdown();
    store.db.close();
    rmSync(directory, { recursive: true, force: true });
  }
});
