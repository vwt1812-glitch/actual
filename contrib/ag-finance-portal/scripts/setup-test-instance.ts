import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { mergeCostGuide } from '../src/config.ts';
import { validateConfig } from '../src/domain.ts';
import type { Config } from '../src/domain.ts';
import { createStore } from '../src/store.ts';

// Deliberately separate from normal configuration and from the synthetic demo.
const directory = resolve('data/test-instance');
const database = resolve(directory, 'portal.sqlite');
const credentials = resolve(directory, 'ZUGANGSDATEN.txt');
if (existsSync(database) || existsSync(credentials)) {
  throw new Error(
    'Testinstanz existiert bereits; vorhandene Uploads bleiben erhalten. Zum Starten Start-TestInstance.ps1 verwenden.',
  );
}
mkdirSync(directory, { recursive: true, mode: 0o700 });
const example = JSON.parse(
  readFileSync('config.example.json', 'utf8'),
) as Config;
delete example.actual;
const config = validateConfig(mergeCostGuide({ ...example, testMode: true }));
writeFileSync(
  resolve(directory, 'config.json'),
  JSON.stringify(config, null, 2),
  { mode: 0o600 },
);
const store = createStore(database, config);
try {
  const accounts = [
    {
      name: 'Test Admin',
      role: 'admin' as const,
      fund: config.bankFees?.fund || config.funds[4].key,
    },
    ...config.funds.slice(0, 4).map(fund => ({
      name: `Test ${fund.name}`,
      role: 'member' as const,
      fund: fund.key,
    })),
  ];
  const lines = [
    'AG-Finanzportal – getrennte lokale Testinstanz',
    'Adresse: http://127.0.0.1:5010',
    '',
    'Nur auf diesem Computer erreichbar. Keine Bank-/Actual-Verbindung.',
    'Die Datenbank beginnt leer. Keine echten Bankzugangsdaten eingeben.',
    'Diese Datei enthält private Testpasswörter. Nicht weitergeben oder committen.',
    '',
  ];
  for (const account of accounts) {
    const password = randomBytes(18).toString('base64url');
    store.addUser(account.name, account.role, account.fund, password);
    lines.push(`${account.name}\nPasswort: ${password}\n`);
  }
  writeFileSync(credentials, lines.join('\n'), { mode: 0o600, flag: 'wx' });
  store.status('bank', {
    state: 'test',
    message: 'Getrennte Testdatenbank · keine Bank-/Actual-Verbindung',
  });
} finally {
  store.db.close();
}
console.log(`Leere Testinstanz angelegt. Zugangsdaten: ${credentials}`);
