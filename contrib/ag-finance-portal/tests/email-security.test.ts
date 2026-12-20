import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';

import nodemailer from 'nodemailer';
import type { SendMailOptions } from 'nodemailer';

import { authentication } from '../src/auth.ts';
import type { Config } from '../src/domain.ts';
import { normalizeEmail } from '../src/email.ts';
import { resetMailer } from '../src/mail.ts';
import { portalServer } from '../src/server.ts';
import { createStore } from '../src/store.ts';

const config = JSON.parse(
  readFileSync('config.example.json', 'utf8'),
) as Config;
const unsafe = [
  'local@good.invalid\uff20other.invalid',
  'local@good.invalid\uff0fother.invalid',
  'local@good\uff05.invalid',
  'local@good.invalid\u00a0@other.invalid',
  'local@good.invalid"".other.invalid',
  'local@good.invalid<>.other.invalid',
  'Name <local@example.invalid>',
  'local@example.invalid,other@example.invalid',
  'local(comment)@example.invalid',
  '"local"@example.invalid',
  'a..b@example.invalid',
  '.local@example.invalid',
  'local.@example.invalid',
  'local@-example.invalid',
  'local@example_.invalid',
  'local@example.invalid.',
  'local@[127.0.0.1]',
  'local@127.0.0.1',
  'local@localhost',
  'local@exämple.invalid',
  'lókál@example.invalid',
  'local@exam\u200bple.invalid',
  'local@exam\u202eple.invalid',
  'local@example.invalid\r\nBcc: other@example.invalid',
  '\tlocal@example.invalid',
  'local@example.invalid\n',
  `${'a'.repeat(65)}@example.invalid`,
  `local@${'a'.repeat(64)}.invalid`,
];

void test('mailbox validation accepts one ASCII mailbox and rejects ambiguous addresses without silent Unicode mapping', () => {
  assert.equal(
    normalizeEmail('  Local.Name+tag@EXAMPLE.INVALID  '),
    'Local.Name+tag@example.invalid',
  );
  assert.equal(
    normalizeEmail("a!#$%&'*+/=?^_`{|}~-z@example.invalid"),
    "a!#$%&'*+/=?^_`{|}~-z@example.invalid",
  );
  assert.equal(
    normalizeEmail('local@xn--bcher-kva.invalid'),
    'local@xn--bcher-kva.invalid',
  );
  for (const input of [...unsafe, '', '   ', null, undefined, {}, 123]) {
    assert.equal(normalizeEmail(input), null);
  }
});

void test('patched mailer no longer manufactures a domain from the original Unicode regression input', async () => {
  const transport = nodemailer.createTransport({
    streamTransport: true,
    buffer: true,
  });
  const result = await transport.sendMail({
    from: 'sender@example.invalid',
    to: unsafe[0],
    text: 'synthetic local regression',
  });
  assert.deepEqual(result.envelope.to, [unsafe[0]]);
});

void test('reset mail validates sender and recipient before delivery and fixes the exact SMTP envelope', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'ag-local-mail-'));
  const transport = nodemailer.createTransport({
    streamTransport: true,
    buffer: true,
  });
  const actualSend = transport.sendMail.bind(transport);
  const messages: SendMailOptions[] = [];
  const envelopes: { from: string | false; to: string[] }[] = [];
  const options: unknown[] = [];
  t.mock.method(transport, 'sendMail', async (message: SendMailOptions) => {
    messages.push(message);
    const result = await actualSend(message);
    envelopes.push(result.envelope);
    return result;
  });
  t.mock.method(
    nodemailer,
    'createTransport',
    (input: {
      secure: boolean;
      requireTLS: boolean;
      tls: { minVersion: string; rejectUnauthorized: boolean };
      disableFileAccess: boolean;
      disableUrlAccess: boolean;
    }) => {
      options.push({
        secure: input.secure,
        requireTLS: input.requireTLS,
        tls: input.tls,
        disableFileAccess: input.disableFileAccess,
        disableUrlAccess: input.disableUrlAccess,
      });
      return transport;
    },
  );
  try {
    const filename = join(directory, 'smtp.json');
    const passwordFile = join(directory, 'synthetic-password');
    writeFileSync(passwordFile, randomBytes(24).toString('base64url'));
    const settings = {
      host: 'smtp.example.invalid',
      port: 465,
      user: 'synthetic',
      passwordFile,
      from: 'Sender@EXAMPLE.INVALID',
    };
    for (const port of [465, 587]) {
      writeFileSync(filename, JSON.stringify({ ...settings, port }));
      const mail = resetMailer(filename)!;
      for (const input of unsafe) {
        await assert.rejects(
          mail.send(input, 'Synthetic', 'https://example.invalid/#synthetic'),
          /E-Mail-Adresse prüfen/,
        );
      }
      assert.equal(messages.length, envelopes.length);
      const recipient = "Local.!#$%&'*+/=?^_`{|}~-+tag@EXAMPLE.INVALID";
      await mail.send(
        recipient,
        'Synthetic',
        'https://example.invalid/#synthetic',
      );
      assert.deepEqual(envelopes.at(-1), {
        from: 'Sender@example.invalid',
        to: [normalizeEmail(recipient)],
      });
      assert.deepEqual(messages.at(-1)!.to, {
        name: '',
        address: normalizeEmail(recipient),
      });
      assert.equal(messages.at(-1)!.html, undefined);
      assert.equal(messages.at(-1)!.attachments, undefined);
    }
    assert.equal(messages.length, 2);
    assert.deepEqual(
      options,
      [true, false].map(secure => ({
        secure,
        requireTLS: true,
        tls: { minVersion: 'TLSv1.2', rejectUnauthorized: true },
        disableFileAccess: true,
        disableUrlAccess: true,
      })),
    );
    for (const from of unsafe) {
      writeFileSync(filename, JSON.stringify({ ...settings, from }));
      assert.throws(() => resetMailer(filename), /SMTP-Konfiguration prüfen/);
    }
    assert.equal(options.length, 2);
  } finally {
    t.mock.restoreAll();
    rmSync(directory, { recursive: true, force: true });
  }
});

void test('existing invalid reset addresses issue no token or mail and valid legacy addresses normalize without rewriting data', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'ag-local-reset-email-'));
  const store = createStore(join(directory, 'fixture.sqlite'), config);
  try {
    const id = store.addUser(
      'Local member',
      'member',
      'groupD',
      randomBytes(24).toString('base64url'),
    );
    const sent: string[] = [];
    const auth = authentication(store, {
      origin: 'https://example.invalid',
      sendReset: async address => {
        sent.push(address);
      },
    });
    for (const value of unsafe.slice(0, 2)) {
      store.db.prepare('UPDATE users SET email=? WHERE id=?').run(value, id);
      await auth.requestReset('Local member', 'synthetic');
      assert.equal(sent.length, 0);
      assert.equal(
        store.db.prepare('SELECT count(*) n FROM password_resets').get()!.n,
        0,
      );
      assert(!JSON.stringify(store.auditLog()).includes(value));
      assert(
        store.db.prepare('SELECT email FROM users WHERE id=?').get(id)!
          .email === value,
      );
    }
    store.db
      .prepare('UPDATE users SET email=? WHERE id=?')
      .run('Local.Name@EXAMPLE.INVALID', id);
    await auth.requestReset('Local member', 'synthetic');
    assert.deepEqual(sent, ['Local.Name@example.invalid']);
    assert.equal(
      store.db.prepare('SELECT count(*) n FROM password_resets').get()!.n,
      1,
    );
    assert(
      store.db.prepare('SELECT email FROM users WHERE id=?').get(id)!.email ===
        'Local.Name@EXAMPLE.INVALID',
    );
  } finally {
    store.db.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

void test('local account API rejects ambiguous and non-string email values, stores canonical domains and keeps generic reset responses', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'ag-local-email-http-'));
  const store = createStore(join(directory, 'fixture.sqlite'), config);
  const password = randomBytes(24).toString('base64url');
  const id = store.addUser('Local member', 'member', 'groupD', password);
  const sent: string[] = [];
  const origin = 'http://127.0.0.1';
  const server = portalServer(store, config, {
    origin,
    secure: false,
    publicDir: 'dist/public',
    sendReset: async address => {
      sent.push(address);
    },
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert(address && typeof address !== 'string');
  const base = `http://127.0.0.1:${address.port}`;
  async function send(path: string, input?: unknown, cookie = '') {
    return fetch(base + path, {
      method: input === undefined ? 'GET' : 'POST',
      headers: { Origin: origin, 'x-portal-request': '1', Cookie: cookie },
      ...(input === undefined ? {} : { body: JSON.stringify(input) }),
    });
  }
  try {
    const login = await send('/api/login', { name: 'Local member', password });
    assert.equal(login.status, 200);
    await login.arrayBuffer();
    const cookie = login.headers.get('set-cookie')!.split(';')[0];
    for (const email of [...unsafe, null, {}, 123]) {
      const response = await send(
        '/api/calendar-users',
        { name: 'Synthetic staff', email },
        cookie,
      );
      assert.equal(response.status, 400);
      await response.arrayBuffer();
    }
    assert.equal(store.users().length, 1);
    const created = await send(
      '/api/calendar-users',
      { name: 'Synthetic staff', email: 'Local.Name+tag@EXAMPLE.INVALID' },
      cookie,
    );
    assert.equal(created.status, 201);
    await created.arrayBuffer();
    assert(
      store.db
        .prepare('SELECT email FROM users WHERE name=?')
        .get('Synthetic staff')!.email === 'Local.Name+tag@example.invalid',
    );
    const optional = await send(
      '/api/calendar-users',
      { name: 'No email staff' },
      cookie,
    );
    assert.equal(optional.status, 201);
    await optional.arrayBuffer();
    store.db.prepare('UPDATE users SET email=? WHERE id=?').run(unsafe[0], id);
    const account = await (
      await send('/api/account', undefined, cookie)
    ).json();
    assert.equal(account.mailResetEnabled, false);
    assert.equal(account.emailHint, '');
    const invalid = await send('/api/password-reset/request', {
      name: 'Local member',
    });
    const unknown = await send('/api/password-reset/request', {
      name: 'Missing local user',
    });
    assert.equal(invalid.status, unknown.status);
    assert.deepEqual(await invalid.json(), await unknown.json());
    assert.equal(sent.length, 0);
  } finally {
    server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
    store.db.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

void test('provisioning checks the same mailbox policy before issuing credentials and preserves local-part case', () => {
  const directory = mkdtempSync(join(tmpdir(), 'ag-local-roster-email-'));
  const filename = join(directory, 'fixture.sqlite');
  const roster = join(directory, 'roster.json');
  const credentials = join(directory, 'synthetic-starts.txt');
  try {
    const entries = [
      {
        name: 'Synthetic admin',
        role: 'admin',
        fund: 'groupD',
        email: 'Admin@EXAMPLE.INVALID',
      },
      {
        name: 'Synthetic member',
        role: 'member',
        fund: 'groupD',
        email: unsafe[0],
      },
    ];
    const env = {
      ...process.env,
      PORTAL_DB: filename,
      PORTAL_CONFIG: resolve('config.example.json'),
      PORTAL_ROSTER: roster,
      PORTAL_CREDENTIALS_OUT: credentials,
    };
    writeFileSync(roster, JSON.stringify(entries));
    const rejected = spawnSync(
      process.execPath,
      ['scripts/provision-users.ts'],
      { env, encoding: 'utf8' },
    );
    assert.notEqual(rejected.status, 0);
    assert(!existsSync(credentials));
    entries[1].email = 'Local.Name+tag@EXAMPLE.INVALID';
    writeFileSync(roster, JSON.stringify(entries));
    const accepted = spawnSync(
      process.execPath,
      ['scripts/provision-users.ts'],
      { env, encoding: 'utf8' },
    );
    assert.equal(accepted.status, 0);
    assert(existsSync(credentials));
    const store = createStore(filename, config);
    try {
      assert(
        store.db
          .prepare('SELECT email FROM users WHERE name=?')
          .get('Synthetic member')!.email === 'Local.Name+tag@example.invalid',
      );
    } finally {
      store.db.close();
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
