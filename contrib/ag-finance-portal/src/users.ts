import { loadConfig } from './config.ts';
import { createStore } from './store.ts';
const store = createStore(
  process.env.PORTAL_DB || 'data/portal.sqlite',
  loadConfig(),
);
const [action, name, role, fund] = process.argv.slice(2);
if (
  action === 'add' &&
  name &&
  (role === 'admin' || role === 'member') &&
  fund
) {
  let password = '';
  for await (const chunk of process.stdin) password += chunk;
  const id = store.addUser(name, role, fund, password.replace(/\r?\n$/, ''));
  console.log(`Konto angelegt: ${id}`);
} else if (action === 'list') {
  console.log(JSON.stringify(store.users(), null, 2));
} else {
  throw new Error(
    'Passwort über stdin: npm run users -- add NAME admin|member GRUPPENSCHLÜSSEL',
  );
}
store.db.close();
