import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { request as httpRequest } from 'node:http';
import type { ClientRequest } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { authentication } from '../src/auth.ts';
import type { Config } from '../src/domain.ts';
import { resourcePolicies } from '../src/resource-limits.ts';
import { securityEvents } from '../src/security-events.ts';
import type { SecurityAlert } from '../src/security-events.ts';
import { portalServer } from '../src/server.ts';
import { createStore, digest } from '../src/store.ts';

const config = JSON.parse(
  readFileSync(new URL('../config.example.json', import.meta.url), 'utf8'),
) as Config;
function fixture() {
  const directory = mkdtempSync(join(tmpdir(), 'ag-local-hardening-'));
  const filename = join(directory, 'fixture.sqlite');
  const store = createStore(filename, config);
  return {
    directory,
    filename,
    store,
    close() {
      store.db.close();
      rmSync(directory, { recursive: true, force: true });
    },
  };
}
async function httpFixture() {
  const f = fixture();
  const password = randomBytes(24).toString('base64url');
  const admin = f.store.addUser('Audit admin', 'admin', 'groupD', password);
  const member = f.store.addUser('Audit member', 'member', 'groupD', password);
  f.store.addUser('Audit colleague', 'member', 'groupD', password);
  f.store.addUser('Audit calendar', 'calendar', '', password);
  const alerts: SecurityAlert[] = [];
  const origin = 'http://127.0.0.1';
  const server = portalServer(f.store, config, {
    origin,
    secure: false,
    publicDir: 'dist/public',
    onSecurityAlert: event => alerts.push(event),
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
    ...f,
    server,
    origin,
    base,
    send,
    login,
    password,
    admin,
    member,
    alerts,
    async stop() {
      server.closeAllConnections();
      await new Promise<void>(resolve => server.close(() => resolve()));
      f.close();
    },
  };
}

void test('security events persist counts, emit one threshold alert per window, and never contain raw subjects', () => {
  const f = fixture();
  try {
    const alerts: SecurityAlert[] = [];
    let time = Date.UTC(2026, 11, 1);
    const subject = randomBytes(32).toString('hex');
    const events = securityEvents(f.store, {
      now: () => time,
      onAlert: event => alerts.push(event),
    });
    for (let n = 0; n < 7; n++) events.record('login.failed', subject);
    assert.equal(events.list()[0].count, 7);
    assert.equal(alerts.length, 1);
    const reopened = securityEvents(f.store, {
      now: () => time,
      onAlert: event => alerts.push(event),
    });
    reopened.record('login.failed', subject);
    assert.equal(reopened.list()[0].count, 8);
    assert.equal(alerts.length, 1);
    assert(!JSON.stringify(alerts).includes(subject));
    assert(
      !JSON.stringify(
        f.store.db.prepare('SELECT * FROM security_events').all(),
      ).includes(subject),
    );
    time += 15 * 60000;
    for (let n = 0; n < 5; n++) reopened.record('login.failed', subject);
    assert.equal(alerts.length, 2);
    time += 7 * 86400000 + 1;
    assert.equal(reopened.list().length, 0);
    reopened.record('login.failed', subject);
    assert.equal(
      f.store.db.prepare('SELECT count(*) n FROM security_events').get()!.n,
      1,
    );
  } finally {
    f.close();
  }
});

void test('security event storage stays bounded when many distinct sources are supplied', () => {
  const f = fixture();
  try {
    const monitor = securityEvents(f.store, { onAlert: () => undefined });
    for (let n = 0; n < 2070; n++) {
      monitor.record('login.failed', `source-${n}`);
    }
    assert.equal(
      f.store.db.prepare('SELECT count(*) n FROM security_events').get()!.n,
      2048,
    );
    assert.equal(monitor.list().length, 100);
  } finally {
    f.close();
  }
});

void test('authentication failures produce private security warnings and shared AG reading remains intact', async () => {
  const f = await httpFixture();
  try {
    const admin = await f.login('Audit admin');
    const member = await f.login('Audit member');
    const calendar = await f.login('Audit calendar');
    const wrong = randomBytes(24).toString('base64url');
    for (let n = 0; n < 5; n++) {
      const response = await f.send('/api/login', '', {
        name: 'Audit admin',
        password: wrong,
      });
      assert.equal(response.status, 401);
      await response.arrayBuffer();
    }
    assert.equal(
      f.alerts.filter(event => event.kind === 'login.failed').length,
      1,
    );
    const response = await f.send('/api/security-events', admin);
    assert.equal(response.status, 200);
    const result = await response.json();
    assert(
      result.events.some(
        (event: { kind: string; count: number; alerted: boolean }) =>
          event.kind === 'login.failed' && event.count === 5 && event.alerted,
      ),
    );
    for (const raw of [wrong, f.password, 'Audit admin', '127.0.0.1']) {
      assert(!JSON.stringify(result).includes(raw));
    }
    assert.equal((await f.send('/api/security-events', member)).status, 403);
    assert.equal((await f.send('/api/security-events', calendar)).status, 403);
    assert.equal((await f.send('/api/security-events')).status, 401);
    const document = f.store.upload(
      f.store.users().find(user => user.id === f.admin)!,
      'shared-audit.pdf',
      Buffer.from('%PDF-1.4 shared AG fixture'),
    );
    const state = await (await f.send('/api/state', member)).json();
    assert(
      state.documents.some((entry: { id: string }) => entry.id === document.id),
    );
    assert.equal(
      (await f.send(`/api/documents/${document.id}/download`, member)).status,
      200,
    );
  } finally {
    await f.stop();
  }
});

void test('export rate limits survive service recreation and a fresh window restores access', async () => {
  const f = await httpFixture();
  try {
    const cookie = await f.login('Audit member');
    for (let n = 0; n < resourcePolicies.export.max; n++) {
      const response = await f.send('/api/report?year=2026', cookie);
      assert.equal(response.status, 200);
      await response.arrayBuffer();
    }
    const limited = await f.send('/api/year-report.zip?year=2026', cookie);
    assert.equal(limited.status, 429);
    assert(limited.headers.get('retry-after'));
    await limited.arrayBuffer();
    const auth = authentication(f.store, {
      origin: f.origin,
      onSecurityAlert: () => undefined,
    });
    assert.equal(
      auth.rate(
        `resource:export:${f.member}`,
        resourcePolicies.export.max,
        resourcePolicies.export.windowMs,
      ),
      false,
    );
    f.store.db
      .prepare('UPDATE auth_limits SET until=0 WHERE key=?')
      .run(digest(`resource:export:${f.member}`));
    const available = await f.send('/api/year-report.zip?year=2026', cookie);
    assert.equal(available.status, 200);
    await available.arrayBuffer();
  } finally {
    await f.stop();
  }
});

void test('incomplete uploads cannot exhaust every user slot and disconnects release capacity', async () => {
  const f = await httpFixture();
  const pending: ClientRequest[] = [];
  try {
    const cookie = await f.login('Audit member');
    const colleague = await f.login('Audit colleague');
    const assignment = JSON.stringify({
      kind: 'group',
      fund: 'groupD',
      costTag: config.costTags[0].tag,
    });
    const headers = {
      Origin: f.origin,
      'x-portal-request': '1',
      Cookie: cookie,
      'x-receipt-name': 'pending.pdf',
      'x-receipt-assignment': assignment,
    };
    for (let n = 0; n < resourcePolicies.upload.perUser; n++) {
      const req = httpRequest(f.base + '/api/upload', {
        method: 'POST',
        headers,
      });
      req.on('error', () => undefined);
      req.flushHeaders();
      req.write('%PDF-1.4 ');
      pending.push(req);
    }
    await new Promise(resolve => setTimeout(resolve, 80));
    const response = await fetch(f.base + '/api/upload', {
      method: 'POST',
      headers,
      body: '%PDF-1.4 queued',
    });
    assert.equal(response.status, 429);
    assert.equal(response.headers.get('retry-after'), '2');
    await response.arrayBuffer();
    const other = await fetch(f.base + '/api/upload', {
      method: 'POST',
      headers: { ...headers, Cookie: colleague },
      body: '%PDF-1.4 colleague',
    });
    assert.equal(other.status, 200);
    await other.arrayBuffer();
    await Promise.all(
      pending.map(
        req =>
          new Promise<void>(resolve => {
            req.once('close', resolve);
            req.destroy();
          }),
      ),
    );
    await new Promise(resolve => setTimeout(resolve, 40));
    const retry = await fetch(f.base + '/api/upload', {
      method: 'POST',
      headers,
      body: '%PDF-1.4 released',
    });
    assert.equal(retry.status, 200);
    await retry.arrayBuffer();
  } finally {
    for (const req of pending) req.destroy();
    await f.stop();
  }
});

void test('operational security events do not change the financial data manifest', () => {
  const f = fixture();
  try {
    const file = join(f.directory, 'finance.json');
    const run = (action: string) =>
      execFileSync(
        process.execPath,
        ['scripts/finance-manifest.ts', action, file],
        { env: { ...process.env, PORTAL_DB: f.filename }, stdio: 'pipe' },
      );
    run('write');
    const monitor = securityEvents(f.store, { onAlert: () => undefined });
    monitor.record('login.failed', 'synthetic local source');
    run('verify');
  } finally {
    f.close();
  }
});
