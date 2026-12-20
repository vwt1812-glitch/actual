import { randomBytes } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import { isIP } from 'node:net';

import type { User } from './domain.ts';
import { normalizeEmail } from './email.ts';
import { passwordHashAsync, verifyPasswordAsync } from './passwords.ts';
import { securityEvents } from './security-events.ts';
import type { SecurityAlert } from './security-events.ts';
import { digest } from './store.ts';
import type { Store } from './store.ts';

export type ResetMail = (
  recipient: string,
  name: string,
  resetUrl: string,
) => Promise<void>;
export function clientAddress(
  req: IncomingMessage,
  trustedProxy: string[] = [],
) {
  const peer = (req.socket.remoteAddress || '').replace(/^::ffff:/, '');
  const forwarded = req.headers['x-real-ip'];
  return trustedProxy.includes(peer) &&
    typeof forwarded === 'string' &&
    isIP(forwarded)
    ? forwarded
    : peer;
}
export function authentication(
  store: Store,
  options: {
    origin: string;
    sendReset?: ResetMail;
    now?: () => number;
    onSecurityAlert?: (alert: SecurityAlert) => void;
  },
) {
  const db = store.db;
  const columns = db
    .prepare('PRAGMA table_info(users)')
    .all()
    .map(row => row.name);
  if (!columns.includes('email')) {
    db.exec("ALTER TABLE users ADD COLUMN email TEXT NOT NULL DEFAULT ''");
  }
  if (!columns.includes('must_change_password')) {
    db.exec(
      'ALTER TABLE users ADD COLUMN must_change_password INTEGER NOT NULL DEFAULT 0',
    );
  }
  db.exec(
    'CREATE TABLE IF NOT EXISTS password_resets(hash TEXT PRIMARY KEY,user TEXT NOT NULL REFERENCES users(id),expires INTEGER NOT NULL); CREATE TABLE IF NOT EXISTS auth_limits(key TEXT PRIMARY KEY,count INTEGER NOT NULL,until INTEGER NOT NULL)',
  );
  let active = 0;
  const now = options.now || Date.now;
  const security = securityEvents(store, {
    now,
    onAlert: options.onSecurityAlert,
  });
  function rate(key: string, max: number, window = 15 * 60000) {
    return store.atomic(() => {
      db.prepare('DELETE FROM auth_limits WHERE until<?').run(now());
      const hashed = digest(key);
      const row = db
        .prepare('SELECT count FROM auth_limits WHERE key=?')
        .get(hashed);
      if (
        Number(row?.count || 0) >= max ||
        Number(db.prepare('SELECT count(*) n FROM auth_limits').get()?.n) >
          20000
      ) {
        return false;
      }
      db.prepare(
        'INSERT INTO auth_limits VALUES(?,1,?) ON CONFLICT(key) DO UPDATE SET count=count+1',
      ).run(hashed, now() + window);
      return true;
    });
  }
  async function bounded<T>(work: () => Promise<T>) {
    if (active >= 2) {
      security.record('auth.busy', 'global');
      throw new Error('Anmeldung ausgelastet. Bitte kurz warten');
    }
    active++;
    try {
      return await work();
    } finally {
      active--;
    }
  }
  function sessionFor(id: string) {
    const token = randomBytes(32).toString('hex');
    db.prepare('DELETE FROM sessions WHERE expires<?').run(now());
    db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(
      digest(token),
      id,
      now() + 8 * 3600000,
    );
    store.audit(id, 'session.login', id, {});
    return token;
  }
  function needsPasswordChange(id: string) {
    return !!db
      .prepare('SELECT must_change_password FROM users WHERE id=?')
      .get(id)?.must_change_password;
  }
  async function login(name: string, password: string, address: string) {
    if (
      !rate(`login-ip:${address}`, 60) ||
      !rate(`login-account:${name.toLowerCase()}`, 12)
    ) {
      security.record('login.throttled', address);
      throw new Error(
        'Anmeldung zu oft versucht. Bitte in 15 Minuten erneut versuchen',
      );
    }
    return bounded(async () => {
      const row = db
        .prepare('SELECT * FROM users WHERE name=? AND enabled=1')
        .get(name);
      const hash = row
        ? String(row.password)
        : `s2:unknown-account:${'0'.repeat(128)}`;
      if (!(await verifyPasswordAsync(password, hash)) || !row) {
        security.record('login.failed', address);
        return null;
      }
      // Re-read after the expensive check: concurrent changes must invalidate it.
      const current = db
        .prepare('SELECT password,enabled FROM users WHERE id=?')
        .get(String(row.id));
      if (!current?.enabled || current.password !== row.password) {
        security.record('login.rejected', address);
        return null;
      }
      return sessionFor(String(row.id));
    });
  }
  async function changePassword(
    actor: User,
    currentPassword: string,
    newPassword: string,
  ) {
    if (!rate(`change:${actor.id}`, 6)) {
      security.record('password.throttled', actor.id);
      throw new Error(
        'Passwort zu oft versucht. Bitte später erneut versuchen',
      );
    }
    return bounded(async () => {
      const row = db
        .prepare('SELECT password FROM users WHERE id=? AND enabled=1')
        .get(actor.id);
      if (
        !row ||
        !(await verifyPasswordAsync(currentPassword, String(row.password)))
      ) {
        security.record('password.failed', actor.id);
        throw new Error('Passwort stimmt nicht');
      }
      if (newPassword === currentPassword) {
        throw new Error('Passwort muss sich vom bisherigen unterscheiden');
      }
      const hash = await passwordHashAsync(newPassword);
      store.atomic(() => {
        if (
          db.prepare('SELECT password FROM users WHERE id=?').get(actor.id)
            ?.password !== row.password
        ) {
          throw new Error('Konflikt: Passwort wurde zwischenzeitlich geändert');
        }
        db.prepare(
          'UPDATE users SET password=?,must_change_password=0 WHERE id=?',
        ).run(hash, actor.id);
        db.prepare('DELETE FROM sessions WHERE user=?').run(actor.id);
        db.prepare('DELETE FROM password_resets WHERE user=?').run(actor.id);
        store.audit(actor.id, 'user.password-change', actor.id, {});
      });
    });
  }
  async function requestReset(name: string, address: string) {
    // Same response for existing/unknown accounts and throttled requests.
    if (
      !rate(`reset-ip:${address}`, 10) ||
      !rate(`reset-account:${name.toLowerCase()}`, 3, 3600000)
    ) {
      security.record('reset.throttled', address);
      return;
    }
    if (!options.sendReset) return;
    const row = db
      .prepare(
        "SELECT id,name,email FROM users WHERE name=? AND enabled=1 AND email<>''",
      )
      .get(name);
    if (!row) return;
    const email = normalizeEmail(row.email);
    if (!email) {
      store.audit('system', 'mail.address-invalid', String(row.id), {});
      return;
    }
    const token = randomBytes(32).toString('base64url');
    store.atomic(() => {
      db.prepare('DELETE FROM password_resets WHERE user=? OR expires<?').run(
        String(row.id),
        now(),
      );
      db.prepare('INSERT INTO password_resets VALUES(?,?,?)').run(
        digest(token),
        String(row.id),
        now() + 20 * 60000,
      );
    });
    void options
      .sendReset(email, String(row.name), `${options.origin}/#reset=${token}`)
      .then(() => {
        // Fragment prevents the token appearing in proxy request logs/referrers.
        store.audit(
          String(row.id),
          'user.password-reset-request',
          String(row.id),
          {},
        );
      })
      .catch(() => {
        db.prepare('DELETE FROM password_resets WHERE hash=?').run(
          digest(token),
        );
        store.audit('system', 'mail.delivery-failed', String(row.id), {});
      });
  }
  async function finishReset(token: string, password: string, address: string) {
    if (
      !rate(`reset-finish:${address}`, 10) ||
      !/^[A-Za-z0-9_-]{43}$/.test(token)
    ) {
      security.record('reset.invalid', address);
      throw new Error('Passwort-Link ist ungültig oder abgelaufen');
    }
    return bounded(async () => {
      const row = db
        .prepare(
          'SELECT r.user FROM password_resets r JOIN users u ON u.id=r.user WHERE r.hash=? AND r.expires>? AND u.enabled=1',
        )
        .get(digest(token), now());
      if (!row) {
        security.record('reset.invalid', address);
        throw new Error('Passwort-Link ist ungültig oder abgelaufen');
      }
      const hash = await passwordHashAsync(password);
      store.atomic(() => {
        const claimed = db
          .prepare('DELETE FROM password_resets WHERE hash=? AND expires>?')
          .run(digest(token), now());
        if (claimed.changes !== 1) {
          throw new Error(
            'Passwort-Link wurde bereits verwendet oder ist abgelaufen',
          );
        }
        db.prepare(
          'UPDATE users SET password=?,must_change_password=0 WHERE id=? AND enabled=1',
        ).run(hash, String(row.user));
        db.prepare('DELETE FROM sessions WHERE user=?').run(String(row.user));
        db.prepare('DELETE FROM password_resets WHERE user=?').run(
          String(row.user),
        );
        store.audit(
          String(row.user),
          'user.password-reset',
          String(row.user),
          {},
        );
      });
    });
  }
  return {
    hashPassword: (password: string) =>
      bounded(() => passwordHashAsync(password)),
    login,
    changePassword,
    requestReset,
    finishReset,
    needsPasswordChange,
    rate,
    security,
    mailEnabled: !!options.sendReset,
  };
}
