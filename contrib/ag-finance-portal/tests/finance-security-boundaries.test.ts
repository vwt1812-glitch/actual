import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import type { Config } from '../src/domain.ts';
import { annualReport, reportHTML } from '../src/reporting.ts';
import { portalServer } from '../src/server.ts';
import { createStore } from '../src/store.ts';

async function fixture() {
  const config = JSON.parse(
    readFileSync('config.example.json', 'utf8'),
  ) as Config;
  config.publicSummary = {
    fund: 'groupD',
    origin: 'https://public.example.invalid',
  };
  delete config.actual;
  const directory = mkdtempSync(join(tmpdir(), 'ag-local-finance-boundaries-'));
  const store = createStore(join(directory, 'fixture.sqlite'), config);
  const password = randomBytes(24).toString('base64url');
  store.addUser('Synthetic admin', 'admin', 'groupD', password);
  store.addUser('Synthetic member', 'member', 'groupD', password);
  store.addUser('Synthetic staff', 'calendar', '', password);
  const admin = store.users().find(user => user.role === 'admin')!;
  const receipt = store.upload(
    admin,
    '<img src=x onerror=alert(1)>.pdf',
    Buffer.from('%PDF-1.4 SYNTHETIC-PRIVATE-ORIGINAL'),
  );
  store.finishJob(receipt.id, 'SYNTHETIC-PRIVATE-OCR', {
    amountCents: 1089,
    date: '2026-12-01',
    payee: '<script>alert(1)</script>',
    invoice: 'SIM-PRIVATE-INVOICE',
  });
  store.importTransactions('fixture', [
    {
      id: 'private-transaction',
      date: '2026-12-02',
      amountCents: -1089,
      payee: 'SYNTHETIC-PRIVATE-SUPPLIER',
      notes: 'SYNTHETIC-PRIVATE-NOTE',
    },
  ]);
  const origin = 'http://127.0.0.1';
  const server = portalServer(store, config, {
    origin,
    secure: false,
    publicDir: 'dist/public',
    onSecurityAlert: () => undefined,
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert(address && typeof address !== 'string');
  const base = `http://127.0.0.1:${address.port}`;
  async function send(path: string, cookie = '', data?: unknown) {
    return fetch(base + path, {
      method: data === undefined ? 'GET' : 'POST',
      headers: { Origin: origin, 'x-portal-request': '1', Cookie: cookie },
      ...(data === undefined ? {} : { body: JSON.stringify(data) }),
    });
  }
  async function login(name: string) {
    const response = await send('/api/login', '', { name, password });
    assert.equal(response.status, 200);
    await response.arrayBuffer();
    return response.headers.get('set-cookie')!.split(';')[0];
  }
  return {
    store,
    config,
    send,
    login,
    receipt,
    async close() {
      server.closeAllConnections();
      await new Promise<void>(resolve => server.close(() => resolve()));
      store.db.close();
      rmSync(directory, { recursive: true, force: true });
    },
  };
}

void test('finance API preserves shared AG reading while denying staff, anonymous users and non-admin administration', async () => {
  const f = await fixture();
  try {
    const member = await f.login('Synthetic member');
    const staff = await f.login('Synthetic staff');
    const reads = [
      '/api/accounts?year=2026',
      '/api/report?year=2026',
      '/api/year-report.zip?year=2026',
      `/api/documents/${f.receipt.id}/download`,
      '/api/audit',
      '/api/security-events',
      '/api/bank-files',
      '/api/actual-plan',
    ];
    for (const [index, path] of reads.entries()) {
      const anonymous = await f.send(path);
      assert.equal(anonymous.status, 401);
      await anonymous.arrayBuffer();
      const employee = await f.send(path, staff);
      assert.equal(employee.status, 403);
      await employee.arrayBuffer();
      const financial = await f.send(path, member);
      assert.equal(financial.status, index < 4 ? 200 : 403);
      await financial.arrayBuffer();
    }
    for (const path of [
      '/api/financial-rule',
      '/api/bank-files/commit',
      '/api/users',
      '/api/import/csv',
    ]) {
      for (const cookie of [member, staff]) {
        const response = await f.send(path, cookie, {});
        assert.equal(response.status, 403);
        await response.arrayBuffer();
      }
    }
    const state = await (await f.send('/api/state', member)).json();
    assert(
      state.documents.some((doc: { id: string }) => doc.id === f.receipt.id),
    );
    const calendarState = await (await f.send('/api/state', staff)).json();
    assert.deepEqual(Object.keys(calendarState), ['user']);
  } finally {
    await f.close();
  }
});

void test('shared reading grants no right to alter, trash, reextract or link another uploader receipt', async () => {
  const f = await fixture();
  try {
    const member = await f.login('Synthetic member');
    const original = f.store.get(f.receipt.id);
    const references = f.store.links();
    const operations: [string, unknown][] = [
      [
        '/api/batch',
        {
          items: [
            {
              id: original.id,
              version: original.version,
              fields: { amountCents: 99999 },
            },
          ],
        },
      ],
      [
        '/api/document-corrections',
        {
          action: 'delete',
          items: [{ id: original.id, version: original.version }],
        },
      ],
      ['/api/reextract', { id: original.id, version: original.version }],
      [
        '/api/link',
        {
          id: original.id,
          version: original.version,
          parts: [{ transactionId: 'private-transaction', amount: 1089 }],
        },
      ],
    ];
    for (const [path, data] of operations) {
      const response = await f.send(path, member, data);
      assert.equal(response.status, 400);
      assert.match((await response.json()).error, /Nur eigene Belege/);
      assert.deepEqual(f.store.get(original.id), original);
      assert.deepEqual(f.store.links(), references);
      assert.equal(f.store.snapshot().trash.length, 0);
    }
    const admin = await f.login('Synthetic admin');
    const deleted = await f.send('/api/document-corrections', admin, {
      action: 'delete',
      items: [{ id: original.id, version: original.version }],
    });
    assert.equal(deleted.status, 200);
    await deleted.arrayBuffer();
    assert(f.store.snapshot().trash.some(doc => doc.id === original.id));
    assert.equal(f.store.transactions().length, 1);
  } finally {
    await f.close();
  }
});

void test('public finance summary reads no originals and exports disclose no private receipt details or active HTML', async t => {
  const f = await fixture();
  try {
    const prepare = f.store.db.prepare.bind(f.store.db);
    t.mock.method(f.store.db, 'prepare', (sql: string) => {
      assert(
        !/\bblob\b/i.test(sql),
        'public summary must not read original files',
      );
      return prepare(sql);
    });
    const response = await f.send('/api/public/budget?year=2026');
    assert.equal(response.status, 200);
    const value = await response.json();
    assert.deepEqual(
      Object.keys(value).sort(),
      [
        'schemaVersion',
        'year',
        'name',
        'monthlyCents',
        'creditedCents',
        'spentCents',
        'reservedCents',
        'availableCents',
        'balanceCents',
        'categories',
        'asOf',
      ].sort(),
    );
    const serialized = JSON.stringify(value);
    for (const privateValue of [
      f.receipt.id,
      'Synthetic admin',
      'SYNTHETIC-PRIVATE',
      'SIM-PRIVATE-INVOICE',
      'private-transaction',
      '<script>',
      '<img',
    ]) {
      assert(!serialized.includes(privateValue));
    }
    t.mock.restoreAll();
    const report = annualReport(f.store, f.config, 2026);
    const html = reportHTML(report);
    assert(!html.includes('<img src=x'));
    assert(!html.includes('<script>alert(1)</script>'));
    assert(html.includes('&lt;img'));
    assert(
      report.files.every(
        file =>
          file.path.startsWith('belege/') &&
          !file.path.split('/').includes('..'),
      ),
    );
  } finally {
    t.mock.restoreAll();
    await f.close();
  }
});
