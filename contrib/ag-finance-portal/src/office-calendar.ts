import { randomUUID } from 'node:crypto';

import type { Config, User } from './domain.ts';
import {
  officeDate,
  shiftOfficeDay,
  validOfficeDay,
  validOfficeSlot,
} from './office-times.ts';
import type { OfficeBooking, OfficeSlot } from './office-times.ts';
import type { Store } from './store.ts';

export function officeCalendar(
  store: Store,
  now: () => Date = () => new Date(),
  config: Pick<Config, 'calendarCoManagers'> = {},
) {
  const db = store.db;
  db.exec(`CREATE TABLE IF NOT EXISTS office_reservations(
    id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES users(id),
    day TEXT NOT NULL, start TEXT NOT NULL, end TEXT NOT NULL,
    title TEXT NOT NULL, request_key TEXT NOT NULL,
    version INTEGER NOT NULL DEFAULT 1, cancelled INTEGER NOT NULL DEFAULT 0,
    created TEXT NOT NULL, UNIQUE(owner,request_key), CHECK(start<end));
    CREATE INDEX IF NOT EXISTS office_reservations_slot ON office_reservations(day,start,end) WHERE cancelled=0;`);
  function booking(row: Record<string, unknown>): OfficeBooking {
    return {
      id: String(row.id),
      owner: String(row.owner),
      ownerName: String(row.owner_name),
      day: String(row.day),
      start: String(row.start),
      end: String(row.end),
      title: String(row.title),
      version: Number(row.version),
    };
  }
  const select =
    'SELECT r.*,u.name owner_name FROM office_reservations r JOIN users u ON u.id=r.owner';
  function editableOwners(actor: User): Set<string> | null {
    const current = db
      .prepare('SELECT role FROM users WHERE id=? AND enabled=1')
      .get(actor.id);
    if (
      !current ||
      !['admin', 'member', 'calendar'].includes(String(current.role))
    ) {
      return new Set();
    }
    if (current.role === 'admin') return null;
    const owners = new Set([actor.id]);
    let manager = actor.id;
    if (current.role === 'calendar') {
      const assignment = db
        .prepare(
          "SELECT m.manager FROM calendar_user_managers m JOIN users u ON u.id=m.manager WHERE m.user=? AND u.enabled=1 AND u.role='member'",
        )
        .get(actor.id);
      if (!assignment) return owners;
      manager = String(assignment.manager);
    }
    const principals = (
      config.calendarCoManagers?.find(group => group.includes(manager)) || [
        manager,
      ]
    ).filter(
      id =>
        !!db
          .prepare(
            "SELECT id FROM users WHERE id=? AND role='member' AND enabled=1",
          )
          .get(id),
    );
    for (const id of principals) owners.add(id);
    if (principals.length) {
      const staff = db
        .prepare(
          `SELECT u.id FROM calendar_user_managers m JOIN users u ON u.id=m.user WHERE u.role='calendar' AND m.manager IN (${principals.map(() => '?').join(',')})`,
        )
        .all(...principals);
      for (const row of staff) owners.add(String(row.id));
    }
    return owners;
  }
  function requireEdit(actor: User, owner: string) {
    const allowed = editableOwners(actor);
    if (allowed && !allowed.has(owner)) {
      throw new Error(
        'Nur eigene oder freigegebene Gruppenreservierungen können geändert werden',
      );
    }
  }
  function list(from: string, to: string, actor?: User) {
    if (
      !validOfficeDay(from) ||
      !validOfficeDay(to) ||
      to < from ||
      to > shiftOfficeDay(from, 41)
    ) {
      throw new Error(
        'Datum: Kalenderzeitraum muss zwischen einem und 42 Tagen liegen',
      );
    }
    const allowed = actor ? editableOwners(actor) : undefined;
    return db
      .prepare(
        `${select} WHERE r.cancelled=0 AND r.day>=? AND r.day<=? ORDER BY r.day,r.start,r.id`,
      )
      .all(from, to)
      .map(row => ({
        ...booking(row),
        ...(actor
          ? { canEdit: allowed === null || allowed!.has(String(row.owner)) }
          : {}),
      }));
  }
  function validateDetails(input: OfficeSlot & { title: string }) {
    if (
      !input ||
      typeof input.day !== 'string' ||
      typeof input.start !== 'string' ||
      typeof input.end !== 'string' ||
      !validOfficeSlot(input)
    ) {
      throw new Error(
        'Datum: Gültigen Tag und eine Endzeit nach der Startzeit wählen',
      );
    }
    if (input.day < officeDate(now())) {
      throw new Error('Datum: Reservierungen sind ab heute möglich');
    }
    if (
      typeof input.title !== 'string' ||
      !input.title.trim() ||
      input.title.length > 120 ||
      [...input.title].some(
        char => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127,
      )
    ) {
      throw new Error('Anfrage: Anlass mit 1 bis 120 Zeichen angeben');
    }
  }
  function reserve(
    actor: User,
    input: OfficeSlot & { title: string; requestKey: string },
  ) {
    validateDetails(input);
    if (
      typeof input.requestKey !== 'string' ||
      !/^[a-zA-Z0-9_-]{16,80}$/.test(input.requestKey)
    ) {
      throw new Error('Anfrage: Reservierung erneut öffnen');
    }
    const title = input.title.trim();
    return store.atomic(() => {
      requireEdit(actor, actor.id);
      const previous = db
        .prepare(`${select} WHERE r.owner=? AND r.request_key=?`)
        .get(actor.id, input.requestKey);
      if (previous) {
        if (
          previous.cancelled ||
          previous.day !== input.day ||
          previous.start !== input.start ||
          previous.end !== input.end ||
          previous.title !== title
        ) {
          throw new Error(
            'Konflikt: Diese Anfrage wurde bereits anders verwendet. Zeitraum erneut prüfen',
          );
        }
        return booking(previous);
      }
      // BEGIN IMMEDIATE covers both the overlap check and insert, including other connections.
      const conflict = db
        .prepare(
          'SELECT id FROM office_reservations WHERE cancelled=0 AND day=? AND start<? AND end>? LIMIT 1',
        )
        .get(input.day, input.end, input.start);
      if (conflict) {
        throw new Error(
          'Konflikt: Das Büro wurde in diesem Zeitraum bereits reserviert. Bitte eine freie Zeit wählen',
        );
      }
      const id = randomUUID();
      db.prepare(
        'INSERT INTO office_reservations(id,owner,day,start,end,title,request_key,created) VALUES(?,?,?,?,?,?,?,?)',
      ).run(
        id,
        actor.id,
        input.day,
        input.start,
        input.end,
        title,
        input.requestKey,
        now().toISOString(),
      );
      store.audit(actor.id, 'office.reserve', id, {
        day: input.day,
        start: input.start,
        end: input.end,
      });
      return booking(db.prepare(`${select} WHERE r.id=?`).get(id)!);
    });
  }
  function cancel(actor: User, id: string, version: number) {
    if (typeof id !== 'string' || !Number.isSafeInteger(version)) {
      throw new Error('Anfrage: Reservierung prüfen');
    }
    store.atomic(() => {
      const row = db
        .prepare('SELECT * FROM office_reservations WHERE id=?')
        .get(id);
      if (!row || row.cancelled || row.version !== version) {
        throw new Error(
          'Konflikt: Reservierung wurde bereits geändert. Kalender aktualisieren',
        );
      }
      requireEdit(actor, String(row.owner));
      db.prepare(
        'UPDATE office_reservations SET cancelled=1,version=version+1 WHERE id=? AND version=?',
      ).run(id, version);
      store.audit(actor.id, 'office.cancel', id, { owner: row.owner, version });
    });
  }
  function update(
    actor: User,
    id: string,
    version: number,
    input: OfficeSlot & { title: string },
  ) {
    if (typeof id !== 'string' || !Number.isSafeInteger(version)) {
      throw new Error('Anfrage: Reservierung prüfen');
    }
    validateDetails(input);
    return store.atomic(() => {
      const row = db.prepare(`${select} WHERE r.id=?`).get(id);
      if (!row || row.cancelled || row.version !== version) {
        throw new Error(
          'Konflikt: Reservierung wurde bereits geändert. Kalender aktualisieren',
        );
      }
      requireEdit(actor, String(row.owner));
      const conflict = db
        .prepare(
          'SELECT id FROM office_reservations WHERE cancelled=0 AND day=? AND start<? AND end>? AND id<>? LIMIT 1',
        )
        .get(input.day, input.end, input.start, id);
      if (conflict) {
        throw new Error(
          'Konflikt: Das Büro wurde in diesem Zeitraum bereits reserviert. Bitte eine freie Zeit wählen',
        );
      }
      const title = input.title.trim();
      if (
        row.day === input.day &&
        row.start === input.start &&
        row.end === input.end &&
        row.title === title
      ) {
        return booking(row);
      }
      db.prepare(
        'UPDATE office_reservations SET day=?,start=?,end=?,title=?,version=version+1 WHERE id=? AND version=?',
      ).run(input.day, input.start, input.end, title, id, version);
      store.audit(actor.id, 'office.update', id, {
        owner: row.owner,
        version,
        before: {
          day: row.day,
          start: row.start,
          end: row.end,
          title: row.title,
        },
        after: { day: input.day, start: input.start, end: input.end, title },
      });
      return booking(db.prepare(`${select} WHERE r.id=?`).get(id)!);
    });
  }
  return { list, reserve, cancel, update };
}
