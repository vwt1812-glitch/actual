import { authentication } from './auth.ts';
import { loadConfig } from './config.ts';
import { passwordHashAsync } from './passwords.ts';
import { createStore } from './store.ts';
const store = createStore(
  process.env.PORTAL_DB || 'data/portal.sqlite',
  loadConfig(),
);
const [action, name, role, fund] = process.argv.slice(2);
if (
  action === 'add' &&
  name &&
  (role === 'admin' || role === 'member' || role === 'calendar') &&
  (fund || role === 'calendar')
) {
  let password = '';
  for await (const chunk of process.stdin) password += chunk;
  const id = store.addUser(
    name,
    role,
    role === 'calendar' ? '' : fund,
    password.replace(/\r?\n$/, ''),
  );
  if (role === 'calendar') {
    authentication(store, {
      origin: process.env.PORTAL_ORIGIN || 'https://budget.rpiblog.de',
    });
    store.db
      .prepare('UPDATE users SET must_change_password=1 WHERE id=?')
      .run(id);
  }
  console.log(`Konto angelegt: ${id}`);
} else if (action === 'password' && name) {
  authentication(store, {
    origin: process.env.PORTAL_ORIGIN || 'https://budget.rpiblog.de',
  });
  const target = store.users().find(user => user.name === name);
  if (!target) throw new Error('Konto nicht gefunden');
  let password = '';
  for await (const chunk of process.stdin) {
    password += chunk;
    if (password.length > 258) throw new Error('Passwort zu lang');
  }
  const hash = await passwordHashAsync(password.replace(/\r?\n$/, ''));
  store.atomic(() => {
    store.db
      .prepare('UPDATE users SET password=?,must_change_password=1 WHERE id=?')
      .run(hash, target.id);
    store.db.prepare('DELETE FROM sessions WHERE user=?').run(target.id);
    store.db.prepare('DELETE FROM password_resets WHERE user=?').run(target.id);
    store.audit('local-recovery', 'user.password-recovery', target.id, {});
  });
  console.log(
    'Startpasswort gesetzt. Änderung bei nächster Anmeldung erforderlich.',
  );
} else if (action === 'list') {
  console.log(JSON.stringify(store.users(), null, 2));
} else {
  throw new Error(
    'Passwort über stdin: npm run users -- add NAME admin|member GRUPPENSCHLÜSSEL oder add NAME calendar',
  );
}
store.db.close();
