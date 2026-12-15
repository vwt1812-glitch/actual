import { useEffect, useState } from 'react';
import { Trans } from 'react-i18next';

import { api } from './shared.ts';

type CalendarUser = { id: string; name: string; enabled: boolean };
export function CalendarUsers({
  busy,
  refreshKey,
  run,
}: {
  busy: boolean;
  refreshKey: unknown;
  run: (work: () => Promise<unknown>) => Promise<void>;
}) {
  const [users, setUsers] = useState<CalendarUser[]>([]);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  const [created, setCreated] = useState<{
    name: string;
    startPassword: string;
  } | null>(null);
  useEffect(() => {
    let active = true;
    void api<CalendarUser[]>('calendar-users')
      .then(value => {
        if (active) {
          setUsers(value);
          setError('');
        }
      })
      .catch(e => {
        if (active) {
          setError(
            e instanceof Error
              ? e.message
              : 'Konten konnten nicht geladen werden',
          );
        }
      });
    return () => {
      active = false;
    };
  }, [refreshKey]);
  return (
    <section>
      <h2>
        <Trans>Mitarbeiterzugänge · nur Bürokalender</Trans>
      </h2>
      <p>
        <Trans>
          Diese persönlichen Konten können ausschließlich den Bürokalender
          nutzen. Finanzdaten, Belege und Verwaltung sind serverseitig gesperrt.
        </Trans>
      </p>
      <p>
        <Trans>
          Du kannst deine eigenen Mitarbeiterzugänge und ausdrücklich für dich
          freigegebene gemeinsame Zugänge verwalten. Hannah und Ernesto
          verwalten die Mitarbeiterzugänge der politbande gemeinsam. Admins
          können alle Mitarbeiterzugänge verwalten.
        </Trans>
      </p>
      {error && <p role="alert">{error}</p>}
      <div className="list-filters">
        <label>
          <Trans>Benutzername für Mitarbeiterzugang</Trans>
          <input
            value={name}
            maxLength={80}
            autoComplete="off"
            onChange={event => setName(event.target.value)}
          />
        </label>
        <label>
          <Trans>E-Mail für Passwortwiederherstellung (optional)</Trans>
          <input
            type="email"
            value={email}
            maxLength={254}
            autoComplete="off"
            onChange={event => setEmail(event.target.value)}
          />
        </label>
      </div>
      <button
        disabled={busy || !name.trim()}
        onClick={() =>
          void run(async () => {
            setCreated(null);
            const result = await api<{ name: string; startPassword: string }>(
              'calendar-users',
              { name, email },
            );
            setCreated(result);
            setName('');
            setEmail('');
          })
        }
      >
        <Trans>Mitarbeiterzugang anlegen</Trans>
      </button>
      <p>
        <Trans>
          Das zufällige Startpasswort wird nur einmal angezeigt und muss beim
          ersten Anmelden geändert werden. Bitte vertraulich an die Person
          weitergeben. Es wird keine automatische Einladungsmail versendet.
        </Trans>
      </p>
      {created && (
        <div className="notice" role="status">
          <p>
            {created.name} · <Trans>Einmal angezeigtes Startpasswort:</Trans>{' '}
            <code>{created.startPassword}</code>
          </p>
          <button className="quiet" onClick={() => setCreated(null)}>
            <Trans>Startpasswort ausblenden</Trans>
          </button>
        </div>
      )}
      {users.map(user => (
        <div className="user" key={user.id}>
          <strong>{user.name}</strong>
          <span>
            {user.enabled ? (
              <Trans>Aktiv · nur Bürokalender</Trans>
            ) : (
              <Trans>Deaktiviert</Trans>
            )}
          </span>
          <button
            className="quiet"
            disabled={busy}
            onClick={() =>
              void run(() =>
                api('calendar-users/enabled', {
                  id: user.id,
                  enabled: !user.enabled,
                  expectedEnabled: user.enabled,
                }),
              )
            }
          >
            {user.enabled ? (
              <Trans>Zugang deaktivieren</Trans>
            ) : (
              <Trans>Zugang wieder aktivieren</Trans>
            )}
          </button>
        </div>
      ))}
    </section>
  );
}
