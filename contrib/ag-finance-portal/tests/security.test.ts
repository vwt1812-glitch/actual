import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import type { IncomingMessage } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { authentication, clientAddress } from '../src/auth.ts';
import type { Config } from '../src/domain.ts';
import { passwordHash, verifyPasswordAsync } from '../src/passwords.ts';
import { portalServer } from '../src/server.ts';
import { createStore, digest } from '../src/store.ts';
const config = JSON.parse(
  readFileSync(new URL('../config.example.json', import.meta.url), 'utf8'),
) as Config;
function fixture() {
  const directory = mkdtempSync(join(tmpdir(), 'ag-auth-security-'));
  const store = createStore(join(directory, 'db.sqlite'), config);
  const id = store.addUser(
    'Example',
    'member',
    'groupD',
    'initial-password-example',
  );
  return {
    store,
    id,
    close() {
      store.db.close();
      rmSync(directory, { recursive: true, force: true });
    },
  };
}
void test('password changes require the old password and invalidate every session and reset token', async () => {
  const f = fixture();
  try {
    const auth = authentication(f.store, {
      origin: 'https://finance.example.invalid',
    });
    const one = await auth.login(
      'Example',
      'initial-password-example',
      'ip-one',
    );
    const two = await auth.login(
      'Example',
      'initial-password-example',
      'ip-two',
    );
    assert(one && two);
    const actor = f.store.session(one)!;
    await assert.rejects(
      auth.changePassword(actor, 'wrong-password', 'new-long-password-example'),
      /stimmt nicht/,
    );
    assert(f.store.session(one));
    await auth.changePassword(
      actor,
      'initial-password-example',
      'new-long-password-example',
    );
    assert.equal(f.store.session(one), null);
    assert.equal(f.store.session(two), null);
    assert.equal(
      await auth.login('Example', 'initial-password-example', 'ip-one'),
      null,
    );
    assert(await auth.login('Example', 'new-long-password-example', 'ip-one'));
    assert(
      String(
        f.store.db.prepare('SELECT password FROM users WHERE id=?').get(f.id)
          ?.password,
      ).startsWith('s2:'),
    );
    assert.throws(() => passwordHash('12345678901234'), /15/);
    assert(
      await verifyPasswordAsync(
        'new-long-password-example',
        String(
          f.store.db.prepare('SELECT password FROM users WHERE id=?').get(f.id)
            ?.password,
        ),
      ),
    );
  } finally {
    f.close();
  }
});
void test('reset tokens are hashed, expire, are single-use, invalidate prior tokens and never enter audit data', async () => {
  const f = fixture();
  let time = Date.now();
  const mail: string[] = [];
  try {
    const auth = authentication(f.store, {
      origin: 'https://finance.example.invalid',
      now: () => time,
      sendReset: async (_recipient, _name, url) => {
        mail.push(url);
      },
    });
    f.store.db
      .prepare('UPDATE users SET email=? WHERE id=?')
      .run('example@example.invalid', f.id);
    const session = await auth.login(
      'Example',
      'initial-password-example',
      'ip',
    );
    await auth.requestReset('unknown', 'request-ip');
    assert.equal(mail.length, 0);
    await auth.requestReset('Example', 'request-ip');
    const first = new URL(mail[0]).hash.slice('#reset='.length);
    assert.equal(new URL(mail[0]).origin, 'https://finance.example.invalid');
    assert.equal(
      f.store.db.prepare('SELECT hash FROM password_resets').get()?.hash,
      digest(first),
    );
    assert(!JSON.stringify(f.store.auditLog()).includes(first));
    assert(session && f.store.session(session));
    await auth.requestReset('Example', 'request-ip');
    const second = new URL(mail[1]).hash.slice('#reset='.length);
    await assert.rejects(
      auth.finishReset(first, 'new-long-password-example', 'reset-ip'),
      /ungültig/,
    );
    time += 20 * 60000 + 1;
    await assert.rejects(
      auth.finishReset(second, 'new-long-password-example', 'reset-ip'),
      /ungültig/,
    );
    await auth.requestReset('Example', 'request-ip');
    const third = new URL(mail[2]).hash.slice('#reset='.length);
    await auth.finishReset(third, 'new-long-password-example', 'reset-ip');
    await assert.rejects(
      auth.finishReset(third, 'another-long-password-example', 'reset-ip'),
      /ungültig/,
    );
    assert.equal(f.store.session(session!), null);
    assert.equal(
      await auth.login('Example', 'initial-password-example', 'new-ip'),
      null,
    );
    assert(await auth.login('Example', 'new-long-password-example', 'new-ip'));
    assert(!JSON.stringify(f.store.auditLog()).includes(third));
  } finally {
    f.close();
  }
});
void test('authentication limits persist across service recreation and proxy headers are ignored unless explicitly trusted', () => {
  const f = fixture();
  let time = Date.now();
  try {
    const auth = authentication(f.store, {
      origin: 'https://finance.example.invalid',
      now: () => time,
    });
    assert(auth.rate('limited-key', 2, 1000));
    assert(auth.rate('limited-key', 2, 1000));
    assert(!auth.rate('limited-key', 2, 1000));
    const restarted = authentication(f.store, {
      origin: 'https://finance.example.invalid',
      now: () => time,
    });
    assert(!restarted.rate('limited-key', 2, 1000));
    time += 1001;
    assert(restarted.rate('limited-key', 2, 1000));
    const req = {
      socket: { remoteAddress: '::ffff:127.0.0.1' },
      headers: { 'x-real-ip': '203.0.113.8' },
    } as unknown as IncomingMessage;
    assert.equal(clientAddress(req), '127.0.0.1');
    assert.equal(clientAddress(req, ['127.0.0.1']), '203.0.113.8');
    req.headers['x-real-ip'] = 'attacker';
    assert.equal(clientAddress(req, ['127.0.0.1']), '127.0.0.1');
  } finally {
    f.close();
  }
});
void test('HTTPS cookies, CSRF, initial-password gating, private account email and generic recovery responses are enforced over HTTP', async () => {
  const f = fixture();
  const configuredOrigin = 'https://finance.example.invalid';
  const server = portalServer(f.store, config, {
    origin: configuredOrigin,
    publicDir: '.',
    secure: true,
  });
  f.store.db
    .prepare('UPDATE users SET email=?,must_change_password=1 WHERE id=?')
    .run('example@example.invalid', f.id);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert(address && typeof address !== 'string');
  const base = `http://127.0.0.1:${address.port}`;
  const headers: Record<string, string> = {
    Origin: configuredOrigin,
    'x-portal-request': '1',
    'Content-Type': 'application/json',
  };
  try {
    assert.equal((await fetch(`${base}/api/state`)).status, 401);
    assert.equal(
      (
        await fetch(`${base}/api/login`, {
          method: 'POST',
          headers: { ...headers, Origin: 'https://attacker.invalid' },
          body: JSON.stringify({
            name: 'Example',
            password: 'initial-password-example',
          }),
        })
      ).status,
      403,
    );
    const login = await fetch(`${base}/api/login`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        name: 'Example',
        password: 'initial-password-example',
      }),
    });
    assert.equal(login.status, 200);
    const cookie = login.headers.get('set-cookie')!;
    assert(cookie.startsWith('__Host-portal='));
    assert(cookie.includes('Secure'));
    assert(cookie.includes('HttpOnly'));
    assert(cookie.includes('SameSite=Strict'));
    headers.Cookie = cookie.split(';')[0];
    const state = await (await fetch(`${base}/api/state`, { headers })).json();
    assert.equal(state.user.mustChangePassword, true);
    assert.equal(state.documents, undefined);
    assert.equal(state.transactions, undefined);
    assert.equal(
      (await fetch(`${base}/api/accounts?year=2026`, { headers })).status,
      403,
    );
    assert.equal(
      (await fetch(`${base}/api/year-report.zip?year=2026`, { headers }))
        .status,
      403,
    );
    const info = await (await fetch(`${base}/api/account`, { headers })).json();
    assert.equal(info.emailHint, 'ex…@example.invalid');
    assert.equal(info.mailResetEnabled, false);
    const a = await (
      await fetch(`${base}/api/password-reset/request`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ name: 'Example' }),
      })
    ).json();
    const b = await (
      await fetch(`${base}/api/password-reset/request`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ name: 'unknown' }),
      })
    ).json();
    assert.deepEqual(a, b);
    const change = await fetch(`${base}/api/password/change`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        currentPassword: 'initial-password-example',
        password: 'new-long-password-example',
      }),
    });
    assert.equal(change.status, 200);
    assert.equal((await fetch(`${base}/api/state`, { headers })).status, 401);
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
    f.close();
  }
});
