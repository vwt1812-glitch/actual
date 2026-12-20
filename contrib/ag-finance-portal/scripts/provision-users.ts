import { randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

import { authentication } from '../src/auth.ts';
import { loadConfig } from '../src/config.ts';
import { normalizeEmail } from '../src/email.ts';
import { passwordHash } from '../src/passwords.ts';
import { createStore } from '../src/store.ts';

// Operates only on an explicit target database. Roster and passwords stay private.
if (
  !process.env.PORTAL_DB ||
  !process.env.PORTAL_ROSTER ||
  !process.env.PORTAL_CREDENTIALS_OUT
) {
  throw new Error(
    'PORTAL_DB, PORTAL_ROSTER und PORTAL_CREDENTIALS_OUT erforderlich',
  );
}
const config = loadConfig();
const store = createStore(process.env.PORTAL_DB, config);
authentication(store, {
  origin: process.env.PORTAL_ORIGIN || 'https://budget.rpiblog.de',
});
type Entry = {
  name: string;
  previousName?: string;
  role: 'admin' | 'member';
  fund: string;
  email: string;
};
const roster = JSON.parse(
  readFileSync(process.env.PORTAL_ROSTER, 'utf8'),
) as Entry[];
if (
  !Array.isArray(roster) ||
  roster.length < 2 ||
  roster.length > 20 ||
  roster.filter(user => user.role === 'admin').length < 1 ||
  new Set(roster.map(user => user.name)).size !== roster.length
) {
  throw new Error('Kontenliste prüfen');
}
for (const user of roster) {
  if (
    !user.name ||
    user.name.length > 80 ||
    !['admin', 'member'].includes(user.role) ||
    !config.funds.some(fund => fund.key === user.fund) ||
    !normalizeEmail(user.email)
  ) {
    throw new Error('Kontendaten prüfen');
  }
}
const credentials: string[] = [
  'AG-Finanzportal – private Startzugänge',
  process.env.PORTAL_ORIGIN || 'https://budget.rpiblog.de',
  'Nach der Anmeldung muss das Startpasswort geändert werden.',
  'Diese Datei nicht per unverschlüsselter Mail oder in Gruppenchats verteilen.',
  '',
];
// Reserve the private output before mutating; never overwrite existing credentials.
writeFileSync(process.env.PORTAL_CREDENTIALS_OUT, '', {
  flag: 'wx',
  mode: 0o600,
});
try {
  store.atomic(() => {
    const active: string[] = [];
    for (const entry of roster) {
      const password = randomBytes(24).toString('base64url');
      const old = store.db
        .prepare('SELECT id FROM users WHERE name=?')
        .get(entry.previousName || entry.name);
      const id = old
        ? String(old.id)
        : store.addUser(
            entry.name,
            entry.role,
            entry.fund,
            password,
            'production-setup',
          );
      store.db
        .prepare(
          'UPDATE users SET name=?,role=?,fund=?,email=?,password=?,enabled=1,must_change_password=1 WHERE id=?',
        )
        .run(
          entry.name,
          entry.role,
          entry.fund,
          normalizeEmail(entry.email)!,
          passwordHash(password),
          id,
        );
      active.push(id);
      credentials.push(`${entry.name}\nStartpasswort: ${password}\n`);
      store.audit('production-setup', 'user.provision', id, {
        role: entry.role,
        fund: entry.fund,
      });
    }
    for (const user of store.users()) {
      if (!active.includes(user.id)) {
        store.db.prepare('UPDATE users SET enabled=0 WHERE id=?').run(user.id);
      }
    }
    store.db.prepare('DELETE FROM sessions').run();
    store.db.prepare('DELETE FROM password_resets').run();
    writeFileSync(process.env.PORTAL_CREDENTIALS_OUT!, credentials.join('\n'), {
      mode: 0o600,
    });
  });
} finally {
  store.db.close();
}
console.log(
  `Konten eingerichtet: ${roster.length}. Startpasswörter ausschließlich in der privaten Ausgabedatei.`,
);
