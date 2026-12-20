import { digest } from './store.ts';
import type { Store } from './store.ts';

const thresholds = {
  'login.failed': 5,
  'login.throttled': 1,
  'login.rejected': 1,
  'password.failed': 3,
  'password.throttled': 1,
  'reset.throttled': 1,
  'reset.invalid': 3,
  'auth.busy': 3,
  'resource.throttled': 3,
  'resource.busy': 3,
} as const;
export type SecurityKind = keyof typeof thresholds;
export type SecurityEvent = {
  kind: SecurityKind;
  correlation: string;
  count: number;
  firstAt: number;
  lastAt: number;
  alerted: boolean;
};
export type SecurityAlert = SecurityEvent & { event: 'portal.security-alert' };

export function securityEvents(
  store: Store,
  options: {
    now?: () => number;
    onAlert?: (alert: SecurityAlert) => void;
  } = {},
) {
  const now = options.now || Date.now;
  const windowMs = 15 * 60000;
  const db = store.db;
  db.exec(`CREATE TABLE IF NOT EXISTS security_events(
    id TEXT PRIMARY KEY,kind TEXT NOT NULL,subject TEXT NOT NULL,
    first_at INTEGER NOT NULL,last_at INTEGER NOT NULL,
    count INTEGER NOT NULL,alerted INTEGER NOT NULL DEFAULT 0);
    CREATE INDEX IF NOT EXISTS security_events_time ON security_events(last_at);`);
  function record(kind: SecurityKind, subject: string) {
    const time = now();
    const subjectHash = digest(subject);
    const id = digest(`${kind}:${subjectHash}:${Math.floor(time / windowMs)}`);
    const alert = store.atomic(() => {
      db.prepare('DELETE FROM security_events WHERE last_at<?').run(
        time - 7 * 86400000,
      );
      const previous = db
        .prepare(
          'SELECT count,alerted,first_at FROM security_events WHERE id=?',
        )
        .get(id);
      const count = Number(previous?.count || 0) + 1;
      const alerted = !!previous?.alerted || count >= thresholds[kind];
      db.prepare(`INSERT INTO security_events(id,kind,subject,first_at,last_at,count,alerted)
        VALUES(?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET last_at=excluded.last_at,count=excluded.count,alerted=excluded.alerted`).run(
        id,
        kind,
        subjectHash,
        Number(previous?.first_at ?? time),
        time,
        count,
        Number(alerted),
      );
      // Bounded history, including when many different client addresses are seen.
      db.prepare(
        'DELETE FROM security_events WHERE id IN (SELECT id FROM security_events ORDER BY last_at DESC,id LIMIT -1 OFFSET 2048)',
      ).run();
      return alerted && !previous?.alerted
        ? {
            event: 'portal.security-alert' as const,
            kind,
            correlation: subjectHash.slice(0, 12),
            firstAt: Number(previous?.first_at ?? time),
            lastAt: time,
            count,
            alerted: true,
          }
        : null;
    });
    if (alert) {
      try {
        if (options.onAlert) options.onAlert(alert);
        else console.error(JSON.stringify(alert));
      } catch {
        // A notification failure must neither expose payloads nor undo the durable event.
        console.error('portal.security-alert-delivery-failed');
      }
    }
  }
  function list(): SecurityEvent[] {
    return db
      .prepare(
        'SELECT kind,subject,first_at,last_at,count,alerted FROM security_events WHERE last_at>=? ORDER BY last_at DESC,id LIMIT 100',
      )
      .all(now() - 7 * 86400000)
      .map(row => ({
        kind: String(row.kind) as SecurityKind,
        correlation: String(row.subject).slice(0, 12),
        count: Number(row.count),
        firstAt: Number(row.first_at),
        lastAt: Number(row.last_at),
        alerted: !!row.alerted,
      }));
  }
  return { record, list };
}
