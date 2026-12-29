import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

const [action, filename] = process.argv.slice(2);
if (
  !process.env.PORTAL_DB ||
  !filename ||
  !['write', 'verify'].includes(action)
) {
  throw new Error('PORTAL_DB sowie write|verify DATEI erforderlich');
}
const db = new DatabaseSync(process.env.PORTAL_DB, { readOnly: true });
const excluded = new Set([
  'office_reservations',
  'users',
  'calendar_user_managers',
  'sessions',
  'audit',
  'jobs',
  'auth_limits',
  'security_events',
  'password_resets',
  'status',
]);
const tables = db
  .prepare(
    "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
  )
  .all()
  .map(row => String(row.name))
  .filter(name => !excluded.has(name));
const manifest: Record<string, { count: number; hash: string }> = {};
for (const table of tables) {
  if (!/^[a-z_]+$/.test(table)) throw new Error('Unbekannter Tabellenname');
  const hash = createHash('sha256');
  const rows = db.prepare(`SELECT * FROM "${table}" ORDER BY rowid`).all();
  for (const row of rows) {
    for (const [key, value] of Object.entries(row)) {
      hash.update(key).update('\0');
      if (value instanceof Uint8Array) hash.update(value);
      else hash.update(JSON.stringify(value));
      hash.update('\0');
    }
  }
  manifest[table] = { count: rows.length, hash: hash.digest('hex') };
}
const balance = db
  .prepare("SELECT value FROM status WHERE key='bank-opening-balance'")
  .get();
manifest.bankOpening = {
  count: balance ? 1 : 0,
  hash: createHash('sha256')
    .update(String(balance?.value || ''))
    .digest('hex'),
};
// These status rows contain financial allocations, not operational metadata.
for (const prefix of [
  'direct-expense',
  'expense-basis',
  'deposit-refund',
  'overpayment-refund',
]) {
  const rows = db
    .prepare('SELECT key,value FROM status WHERE key LIKE ? ORDER BY key')
    .all(`${prefix}:%`);
  manifest[prefix] = {
    count: rows.length,
    hash: createHash('sha256').update(JSON.stringify(rows)).digest('hex'),
  };
}
db.close();
if (action === 'write') {
  writeFileSync(filename, JSON.stringify(manifest), {
    mode: 0o600,
    flag: 'wx',
  });
} else {
  assert.deepEqual(
    manifest,
    JSON.parse(readFileSync(filename, 'utf8')),
    'Finanzdaten oder Originaldateien wurden bei der Übernahme verändert',
  );
}
console.log(
  action === 'write'
    ? 'Privater Finanzdaten-Prüfstand erstellt.'
    : 'Finanzdaten, Verknüpfungen und Originaldateien unverändert übernommen.',
);
