import assert from 'node:assert/strict';
import { once } from 'node:events';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { SQLInputValue } from 'node:sqlite';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';

import type { Config } from '../src/domain.ts';
import { executeOCR } from '../src/ocr-process.ts';
import { createOCRServer } from '../src/ocr-service.ts';
import { publicBudgetCache } from '../src/public-budget.ts';
import { annualReport, publicBudget } from '../src/reporting.ts';
import { portalServer } from '../src/server.ts';
import { createStore } from '../src/store.ts';

const config = JSON.parse(
  readFileSync(new URL('../config.example.json', import.meta.url), 'utf8'),
) as Config;
config.publicSummary = {
  fund: 'groupD',
  origin: 'https://public.example.invalid',
};
function fixture() {
  const dir = mkdtempSync(join(tmpdir(), 'ag-resources-'));
  const file = join(dir, 'test.sqlite');
  const store = createStore(file, config);
  const id = store.addUser(
    'Synthetic',
    'member',
    'groupD',
    'synthetic-password-only',
  );
  const actor = store.users().find(u => u.id === id)!;
  const original = Buffer.from('%PDF-1.4\nprivate-original');
  const document = store.upload(actor, 'private.pdf', original).id;
  return {
    store,
    file,
    document,
    original,
    close() {
      store.db.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}
void test('metadata, public budgets and reports never materialize original BLOBs; invalid years perform no SQL', () => {
  const f = fixture();
  const prepare = f.store.db.prepare.bind(f.store.db);
  let reads = 0;
  f.store.db.prepare = sql => {
    const statement = prepare(sql);
    for (const method of ['all', 'get'] as const) {
      const run = statement[method].bind(statement);
      Object.defineProperty(statement, method, {
        value: (...args: SQLInputValue[]) => {
          reads++;
          const result = run(...args);
          for (const row of Array.isArray(result) ? result : [result]) {
            assert(
              !row || !Object.hasOwn(row, 'blob'),
              'original loaded in metadata path',
            );
          }
          return result;
        },
      });
    }
    return statement;
  };
  try {
    assert.equal(f.store.get(f.document).name, 'private.pdf');
    assert.equal(f.store.documents().length, 1);
    assert(f.store.accounts(2026));
    assert(publicBudget(f.store, config, 2026));
    assert(annualReport(f.store, config, 2026));
    const cached = publicBudgetCache(f.store, config);
    for (const year of [NaN, Infinity, 2019, 2100, 2026.1]) {
      reads = 0;
      assert.throws(() => f.store.accounts(year), /Finanzjahr/);
      assert.throws(() => publicBudget(f.store, config, year), /Finanzjahr/);
      assert.throws(() => cached(year), /Finanzjahr/);
      assert.equal(reads, 0);
    }
    f.store.correctDocuments(f.store.users()[0], 'delete', [
      { id: f.document, version: f.store.get(f.document).version },
    ]);
    assert.equal(f.store.snapshot().trash.length, 1);
    f.store.db.prepare = prepare;
    assert.deepEqual(f.store.blob(f.document), f.original);
  } finally {
    f.close();
  }
});
void test('public cache expires, stays bounded and invalidates on local and external SQLite writes', () => {
  const f = fixture();
  let time = 0,
    calls = 0;
  const accounts = f.store.accounts;
  f.store.accounts = year => {
    calls++;
    return accounts(year);
  };
  const cached = publicBudgetCache(f.store, config, () => time);
  try {
    const first = cached(2026);
    assert.equal(cached(2026), first);
    assert.equal(calls, 1);
    f.store.db
      .prepare('UPDATE documents SET text=? WHERE id=?')
      .run('changed locally', f.document);
    assert.notEqual(cached(2026), first);
    assert.equal(calls, 2);
    const other = createStore(f.file, config);
    try {
      other.db
        .prepare('UPDATE documents SET text=? WHERE id=?')
        .run('external commit', f.document);
    } finally {
      other.db.close();
    }
    cached(2026);
    assert.equal(calls, 3);
    time = 60001;
    cached(2026);
    assert.equal(calls, 4);
    const bounded = publicBudgetCache(f.store, config, () => time);
    for (let year = 2020; year <= 2028; year++) bounded(year);
    const before = calls;
    bounded(2020);
    assert.equal(calls, before + 1);
  } finally {
    f.close();
  }
});
void test('public HTTP rejects invalid years before loading financial data and keeps private data protected', async () => {
  const f = fixture();
  const server = portalServer(f.store, config, {
    origin: 'http://127.0.0.1',
    secure: false,
    publicDir: '.',
  });
  const accounts = f.store.accounts;
  let calls = 0;
  f.store.accounts = year => {
    calls++;
    return accounts(year);
  };
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert(address && typeof address !== 'string');
  const base = `http://127.0.0.1:${address.port}`;
  try {
    assert.equal(
      (await fetch(base + '/api/public/budget?year=invalid')).status,
      400,
    );
    assert.equal(calls, 0);
    const one = await (
      await fetch(base + '/api/public/budget?year=2026')
    ).text();
    assert.equal(
      await (await fetch(base + '/api/public/budget?year=2026')).text(),
      one,
    );
    assert.equal(calls, 1);
    assert(!one.includes('private.pdf') && !one.includes(f.document));
    assert.equal((await fetch(base + '/api/accounts?year=2026')).status, 401);
  } finally {
    await new Promise<void>(r => server.close(() => r()));
    f.close();
  }
});
void test('OCR abort kills a running native child even if it ignores ordinary termination', async () => {
  const controller = new AbortController();
  const directory = mkdtempSync(join(tmpdir(), 'ag-ocr-cancel-'));
  const pidfile = join(directory, 'pid');
  const running = executeOCR(
    process.execPath,
    [
      '-e',
      'process.on("SIGTERM",()=>{});require("node:fs").writeFileSync(process.argv[1],String(process.pid));setInterval(()=>{},1000)',
      pidfile,
    ],
    controller.signal,
  );
  const rejected = assert.rejects(running, { name: 'AbortError' });
  try {
    for (let attempt = 0; attempt < 150 && !existsSync(pidfile); attempt++) {
      await delay(20);
    }
    assert(existsSync(pidfile), 'Synthetic child did not start');
    const pid = Number(readFileSync(pidfile, 'utf8'));
    const started = Date.now();
    controller.abort();
    await rejected;
    assert(Date.now() - started < 5000);
    assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' });
  } finally {
    controller.abort();
    await rejected;
    rmSync(directory, { recursive: true, force: true });
  }
});
void test('OCR total deadline aborts processing and releases the single-job slot', async () => {
  let stopped = 0;
  const server = createOCRServer({
    timeoutMs: 200,
    extract: async (_data, _mime, options) => {
      try {
        await delay(10000, undefined, { signal: options?.signal });
        return '';
      } finally {
        stopped++;
      }
    },
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert(address && typeof address !== 'string');
  const base = `http://127.0.0.1:${address.port}`;
  try {
    for (let i = 0; i < 2; i++) {
      const response = await fetch(base + '/extract', {
        method: 'POST',
        headers: { 'Content-Type': 'application/pdf' },
        body: '%PDF-1.4\nsynthetic',
      });
      assert.equal(response.status, 504);
      await response.text();
    }
    assert.equal(stopped, 2);
    assert.equal((await fetch(base + '/health')).status, 200);
  } finally {
    await new Promise<void>(r => server.close(() => r()));
  }
});
void test('OCR disconnect cancels processing and frees the slot for the next document', async () => {
  let started!: () => void;
  const began = new Promise<void>(r => {
    started = r;
  });
  let stopped!: () => void;
  const ended = new Promise<void>(r => {
    stopped = r;
  });
  let calls = 0;
  const server = createOCRServer({
    extract: async (_data, _mime, options) => {
      calls++;
      if (calls > 1) return 'next document';
      started();
      try {
        await delay(10000, undefined, { signal: options?.signal });
        return '';
      } finally {
        stopped();
      }
    },
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert(address && typeof address !== 'string');
  const base = `http://127.0.0.1:${address.port}`;
  try {
    const req = request(base + '/extract', {
      method: 'POST',
      headers: { 'Content-Type': 'application/pdf' },
    });
    req.on('error', () => {
      // Intentionally closing this client produces an expected socket error.
    });
    req.end('%PDF-1.4\nsynthetic');
    await began;
    req.destroy();
    await Promise.race([
      ended,
      delay(3000).then(() => {
        throw new Error('OCR was not cancelled');
      }),
    ]);
    const response = await fetch(base + '/extract', {
      method: 'POST',
      headers: { 'Content-Type': 'application/pdf' },
      body: '%PDF-1.4\nnext',
    });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).text, 'next document');
  } finally {
    await new Promise<void>(r => server.close(() => r()));
  }
});
