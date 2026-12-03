import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { backup, DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';

import { allocationPlan } from '../src/allocations.ts';
import {
  candidates,
  extractFields,
  splitShared,
  validateConfig,
} from '../src/domain.ts';
import type { Assignment, Config, User } from '../src/domain.ts';
import { receiptPublisher } from '../src/receipt-api.ts';
import { portalServer } from '../src/server.ts';
import { createStore, mimeOf } from '../src/store.ts';
import { parseCSV, processOne } from '../src/workers.ts';

const config: Config = JSON.parse(
  readFileSync(new URL('../config.example.json', import.meta.url), 'utf8'),
);
function fixture() {
  const directory = mkdtempSync(join(tmpdir(), 'ag-finance-test-'));
  const file = join(directory, 'db.sqlite');
  const store = createStore(file, config);
  const a = store.addUser(
    'Test Admin',
    'admin',
    'groupA',
    'simulated-password-001',
  );
  const b = store.addUser(
    'Test Mitglied',
    'member',
    'groupD',
    'simulated-password-002',
  );
  const admin = store.users().find(u => u.id === a) as User,
    member = store.users().find(u => u.id === b) as User;
  return {
    store,
    file,
    directory,
    admin,
    member,
    cleanup() {
      store.db.close();
      rmSync(directory, { recursive: true, force: true });
    },
  };
}
function upload(f: ReturnType<typeof fixture>, marker = '1', user = f.member) {
  return f.store.upload(
    user,
    `test-${marker}.pdf`,
    Buffer.from(`%PDF-1.4\n simulated-${marker}`),
  ).id;
}
function assignment(f: ReturnType<typeof fixture>): Assignment {
  return {
    responsible: f.admin.id,
    fund: 'groupD',
    costTag: 'software',
    kind: 'shared',
    eligible: false,
  };
}

void test('model conserves every cent and mirrors 2:1:1:1, including rounding', () => {
  validateConfig(config);
  assert.equal(config.grantMonthlyCents, 536800);
  for (let amount = 0; amount < 1000; amount++) {
    assert.equal(
      Object.values(splitShared(amount, config.sharedWeights)).reduce(
        (a, b) => a + b,
        0,
      ),
      amount,
    );
  }
  assert.deepEqual(splitShared(10001, config.sharedWeights), {
    groupA: 4001,
    groupB: 2000,
    groupC: 2000,
    groupD: 2000,
  });
  assert.throws(() => validateConfig({ ...config, grantMonthlyCents: 536801 }));
});
void test('matching requires exact cents and rejects ambiguous or weak matches', () => {
  const fields = {
    amountCents: 12345,
    payee: 'Büro GmbH',
    date: '2026-12-01',
    invoice: 'INV-1234',
    iban: 'DE001234',
  };
  const transaction = {
    id: 'a',
    amountCents: -12345,
    payee: 'Buro GmbH',
    date: '2026-12-02',
    notes: 'INV1234',
    iban: 'DE001234',
  };
  assert.equal(candidates(fields, [transaction]).automatic, true);
  assert.equal(
    candidates(fields, [transaction, { ...transaction, id: 'b' }]).automatic,
    false,
  );
  assert.equal(
    candidates(fields, [{ ...transaction, amountCents: -12344 }]).ranked.length,
    0,
  );
  assert.equal(
    candidates({ amountCents: 12345 }, [transaction]).automatic,
    false,
  );
  assert.equal(
    candidates(fields, [{ ...transaction, amountCents: 12345 }]).ranked.length,
    0,
  );
});
void test('local extraction parses German amounts, invoice number and date', () => {
  assert.deepEqual(
    extractFields('Gesamt: 1.234,56 EUR\nRechnungsnummer: INV-23\n01.12.2026'),
    { amountCents: 123456, date: '2026-12-01', invoice: 'INV-23' },
  );
});
void test('inbox persists originals, rejects unsafe types, and deduplicates content', () => {
  const f = fixture();
  try {
    const id = upload(f);
    assert.equal(
      f.store.upload(f.admin, 'another.pdf', f.store.blob(id)).duplicate,
      true,
    );
    assert.throws(() =>
      f.store.upload(f.member, '../escape.pdf', Buffer.from('%PDF-')),
    );
    assert.throws(() => mimeOf(Buffer.from('<script>')));
    const other = createStore(f.file, config);
    assert.equal(other.get(id).owner, f.member.id);
    assert.ok(other.blob(id).includes('simulated'));
    other.db.close();
  } finally {
    f.cleanup();
  }
});
void test('five distinct accounts, role restrictions, expiring sessions and logout', () => {
  const f = fixture();
  try {
    for (let i = 0; i < 3; i++) {
      f.store.addUser(
        `User ${i}`,
        'member',
        'groupB',
        'simulated-password-003',
      );
    }
    assert.throws(() =>
      f.store.addUser('sixth', 'member', 'groupB', 'simulated-password-006'),
    );
    assert.equal(f.store.login('Test Admin', 'wrong'), null);
    const token = f.store.login(
      'Test Admin',
      'simulated-password-001',
    ) as string;
    assert.equal(f.store.session(token)?.id, f.admin.id);
    f.store.logout(token);
    assert.equal(f.store.session(token), null);
    const id = upload(f, 'admin', f.admin);
    assert.throws(() =>
      f.store.update(f.member, [
        { id, version: 1, fields: { amountCents: 1 } },
      ]),
    );
  } finally {
    f.cleanup();
  }
});
void test('batch edits are atomic, use version checks, and keep identities separate', () => {
  const f = fixture();
  try {
    const first = upload(f),
      second = upload(f, '2', f.admin);
    assert.throws(() =>
      f.store.update(f.member, [
        { id: first, version: 1, assignment: assignment(f) },
        { id: second, version: 1, assignment: assignment(f) },
      ]),
    );
    assert.equal(f.store.get(first).assignment, null);
    f.store.update(f.member, [
      {
        id: first,
        version: 1,
        fields: { amountCents: 10000 },
        assignment: assignment(f),
      },
    ]);
    assert.equal(f.store.get(first).owner, f.member.id);
    assert.equal(f.store.get(first).assignment?.responsible, f.admin.id);
    assert.equal(f.store.get(first).assignment?.eligible, true);
    assert.throws(
      () =>
        f.store.update(f.member, [
          { id: first, version: 1, fields: { amountCents: 20000 } },
        ]),
      /Konflikt/,
    );
    assert.ok(f.store.auditLog().some(row => row.action === 'document.update'));
  } finally {
    f.cleanup();
  }
});
void test('two database connections cannot overwrite concurrent changes', () => {
  const f = fixture();
  const other = createStore(f.file, config);
  try {
    const id = upload(f);
    f.store.update(f.member, [
      { id, version: 1, fields: { amountCents: 300 } },
    ]);
    assert.throws(
      () =>
        other.update(f.member, [
          { id, version: 1, fields: { amountCents: 400 } },
        ]),
      /Konflikt/,
    );
    assert.equal(other.get(id).fields.amountCents, 300);
  } finally {
    other.db.close();
    f.cleanup();
  }
});
void test('idempotent import, partial reimbursements, combined payments and missing coverage', () => {
  const f = fixture();
  try {
    const txs = [
      { id: 'one', date: '2026-12-01', amountCents: -20000 },
      { id: 'two', date: '2026-12-02', amountCents: -1000 },
      { id: 'income', date: '2026-12-01', amountCents: 536800 },
    ];
    f.store.importTransactions(f.admin.id, txs);
    f.store.importTransactions(f.admin.id, txs);
    assert.equal(f.store.transactions().length, 3);
    const id = upload(f);
    f.store.update(f.member, [
      {
        id,
        version: 1,
        fields: { amountCents: 11000 },
        assignment: assignment(f),
      },
    ]);
    f.store.link(f.member, id, 2, [
      { transactionId: 'one', amount: 10000 },
      { transactionId: 'two', amount: 1000 },
    ]);
    assert.deepEqual(f.store.snapshot().missing, ['one']);
    assert.throws(
      () =>
        f.store.link(f.member, id, 2, [
          { transactionId: 'one', amount: 11000 },
        ]),
      /Konflikt/,
    );
    const second = upload(f, '2');
    f.store.update(f.member, [
      {
        id: second,
        version: 1,
        fields: { amountCents: 10000 },
        assignment: { ...assignment(f), costTag: 'nicht-foerderfaehig' },
      },
    ]);
    f.store.link(f.member, second, 2, [
      { transactionId: 'one', amount: 10000 },
    ]);
    assert.equal(f.store.snapshot().missing.length, 0);
    assert.deepEqual(f.store.fundingCheck(2026), {
      outgoingCents: 21000,
      eligibleAssignedCents: 11000,
      ineligibleAssignedCents: 10000,
      needsReviewCents: 0,
    });
    const report = f.store.report(2026);
    assert.equal(report.length, 3);
    assert.equal(
      report[0].documents.find(d => d.id === second)?.assignment?.eligible,
      false,
    );
    assert.equal(report[1].documents[0].linkedCents, 1000);
    assert.equal(
      Object.values(report[1].documents[0].fundAllocations || {}).reduce(
        (a, b) => a + b,
        0,
      ),
      1000,
    );
    assert.throws(() =>
      f.store.importTransactions(f.admin.id, [
        { ...txs[0], amountCents: -100 },
      ]),
    );
  } finally {
    f.cleanup();
  }
});
void test('CSV supports quoted separators and stable IDs; malformed rows fail', () => {
  const text =
    'id;date;amountCents;payee;notes;iban\r\nref1;2026-12-01;-1500;"Büro; Shop";"Rechnung ""12""";DE123\r\n';
  assert.equal(parseCSV(text)[0].payee, 'Büro; Shop');
  assert.equal(parseCSV(text)[0].id, 'csv:ref1');
  assert.throws(() => parseCSV('date;amount\n2026-12-01;12.34'));
});
void test('worker persists extracted data, retries failures, and never needs remote OCR', async () => {
  const f = fixture();
  try {
    const id = upload(f);
    await processOne(
      f.store,
      async () => 'Gesamt: 12,34\nRechnungsnummer: INV-1\n01.12.2026',
    );
    assert.equal(f.store.get(id).fields.amountCents, 1234);
    assert.equal(f.store.get(id).state, 'review');
    const bad = upload(f, 'bad');
    await processOne(f.store, async () => {
      throw new Error('missing tool');
    });
    assert.equal(f.store.get(bad).state, 'error');
    assert.equal(await processOne(f.store, async () => ''), false);
  } finally {
    f.cleanup();
  }
});
void test('receipt adapter reuses existing API and avoids duplicate remote uploads after retry', async () => {
  const f = fixture();
  const previous = process.env.PORTAL_ENABLE_RECEIPT_PUBLISH;
  try {
    const id = upload(f);
    f.store.update(f.member, [
      {
        id,
        version: 1,
        fields: { amountCents: 100 },
        assignment: assignment(f),
      },
    ]);
    f.store.importTransactions('sim', [
      { id: 'tx', date: '2026-12-01', amountCents: -100 },
    ]);
    f.store.link(f.member, id, 2, [{ transactionId: 'tx', amount: 100 }]);
    const tokenFile = join(f.directory, 'token');
    writeFileSync(tokenFile, 'simulated-token');
    const configured = {
      ...config,
      actual: {
        serverURL: 'https://test.invalid',
        budgetId: 'fake-budget',
        accountId: 'fake-account',
        passwordFile: 'unused',
        tokenFile,
        startDate: '2026-01-01',
        bankSync: false,
      },
    };
    let remote = false,
      posts = 0;
    const request: typeof fetch = async (url, options) => {
      if (options?.method === 'POST') {
        remote = true;
        posts++;
        return new Response('{}');
      }
      if (String(url).endsWith('/receipt')) {
        return new Response(new Uint8Array(f.store.blob(id)));
      }
      return Response.json({ data: remote ? [{ id: 'receipt' }] : [] });
    };
    process.env.PORTAL_ENABLE_RECEIPT_PUBLISH = '1';
    const publish = receiptPublisher(f.store, configured, request);
    await assert.rejects(publish(f.member, id, 3));
    await publish(f.admin, id, 3);
    assert.equal(posts, 1);
    assert.equal(f.store.get(id).published, 'complete');
    f.store.db
      .prepare("UPDATE documents SET published='retry' WHERE id=?")
      .run(id);
    await publish(f.admin, id, f.store.get(id).version);
    assert.equal(posts, 1);
  } finally {
    if (previous === undefined) {
      delete process.env.PORTAL_ENABLE_RECEIPT_PUBLISH;
    } else {
      process.env.PORTAL_ENABLE_RECEIPT_PUBLISH = previous;
    }
    f.cleanup();
  }
});
void test('HTTP enforces authentication, shared reading, CSRF, admin privileges and safe download', async () => {
  const f = fixture();
  const origin = 'http://127.0.0.1:5010';
  const server = portalServer(f.store, config, {
    origin,
    secure: false,
    publicDir: resolve('dist/public'),
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const base = `http://127.0.0.1:${address.port}`;
  try {
    assert.equal((await fetch(`${base}/api/state`)).status, 401);
    assert.equal(
      (await fetch(`${base}/api/login`, { method: 'POST', body: '{}' })).status,
      403,
    );
    const login = await fetch(`${base}/api/login`, {
      method: 'POST',
      headers: { Origin: origin, 'x-portal-request': '1' },
      body: JSON.stringify({
        name: 'Test Mitglied',
        password: 'simulated-password-002',
      }),
    });
    assert.equal(login.status, 200);
    assert.match(login.headers.get('set-cookie') || '', /HttpOnly/);
    const cookie = login.headers.get('set-cookie')?.split(';')[0] || '';
    const id = upload(f, 'admin', f.admin);
    const state = await fetch(`${base}/api/state`, {
      headers: { cookie },
    }).then(r => r.json());
    assert.ok(state.documents.some((d: { id: string }) => d.id === id));
    assert.equal(
      (await fetch(`${base}/api/audit`, { headers: { cookie } })).status,
      403,
    );
    const download = await fetch(`${base}/api/documents/${id}/download`, {
      headers: { cookie },
    });
    assert.match(
      download.headers.get('content-disposition') || '',
      /attachment/,
    );
    assert.equal(
      (
        await fetch(`${base}/api/batch`, {
          method: 'POST',
          headers: { cookie, Origin: origin, 'x-portal-request': '1' },
          body: JSON.stringify({
            items: [{ id, version: 1, fields: { amountCents: 100 } }],
          }),
        })
      ).status,
      400,
    );
  } finally {
    await new Promise<void>(r => server.close(() => r()));
    f.cleanup();
  }
});
void test('allocation preview retains tags and refuses incomplete coverage or existing splits', () => {
  const f = fixture();
  try {
    const id = upload(f);
    f.store.update(f.member, [
      {
        id,
        version: 1,
        fields: { amountCents: 10001 },
        assignment: assignment(f),
      },
    ]);
    f.store.importTransactions('sim', [
      { id: 'tx', date: '2026-12-01', amountCents: -10001 },
    ]);
    const actual = {
      id: 'tx',
      amount: -10001,
      date: '2026-12-01',
      notes: 'Original #software',
    };
    const configured = {
      ...config,
      funds: config.funds.map(f => ({ ...f, categoryId: `sim-${f.key}` })),
    };
    assert.throws(() => allocationPlan(f.store, configured, actual));
    f.store.link(f.member, id, 2, [{ transactionId: 'tx', amount: 10001 }]);
    const plan = allocationPlan(f.store, configured, actual);
    assert.equal(plan.notes, 'Original #software');
    assert.equal(
      plan.allocations.reduce((s, p) => s + p.amount, 0),
      -10001,
    );
    assert.equal(plan.allocations.length, 4);
    assert.throws(() =>
      allocationPlan(f.store, configured, {
        ...actual,
        subtransactions: [{ amount: -10001 }],
      }),
    );
    assert.throws(() => allocationPlan(f.store, config, actual));
  } finally {
    f.cleanup();
  }
});
void test('online backup restores original blobs and passes SQLite integrity check', async () => {
  const f = fixture();
  try {
    const id = upload(f);
    const copy = join(f.directory, 'backup.sqlite');
    await backup(f.store.db, copy);
    const db = new DatabaseSync(copy, { readOnly: true });
    assert.equal(
      db.prepare('PRAGMA integrity_check').get()?.integrity_check,
      'ok',
    );
    db.close();
    const restored = createStore(copy, config);
    assert.deepEqual(restored.blob(id), f.store.blob(id));
    assert.equal(restored.get(id).hash, f.store.get(id).hash);
    restored.db.close();
  } finally {
    f.cleanup();
  }
});
