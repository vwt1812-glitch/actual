import { chmod, mkdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { backup, DatabaseSync } from 'node:sqlite';
const directory = resolve(process.env.PORTAL_BACKUP_DIR || 'data/backups');
await mkdir(directory, { recursive: true, mode: 0o700 });
const db = new DatabaseSync(process.env.PORTAL_DB || 'data/portal.sqlite');
const filename = join(
  directory,
  `portal-${new Date().toISOString().replaceAll(':', '-')}.sqlite`,
);
await backup(db, filename);
await chmod(filename, 0o600);
db.close();
const verify = new DatabaseSync(filename, { readOnly: true });
if (verify.prepare('PRAGMA integrity_check').get()?.integrity_check !== 'ok') {
  throw new Error('Backup-Prüfung fehlgeschlagen');
}
verify.close();
console.log('Konsistentes Backup erstellt und geprüft.');
