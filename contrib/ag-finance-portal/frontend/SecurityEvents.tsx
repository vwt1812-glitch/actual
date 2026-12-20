import { useEffect, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import type { SecurityEvent } from '../src/security-events.ts';

import { api } from './shared.ts';

const labels: Record<SecurityEvent['kind'], string> = {
  'login.failed': 'Fehlgeschlagene Anmeldungen',
  'login.throttled': 'Gebremste Anmeldeversuche',
  'login.rejected': 'Während der Anmeldung entzogener Zugang',
  'password.failed': 'Abgewiesene Passwortänderungen',
  'password.throttled': 'Gebremste Passwortänderungen',
  'reset.throttled': 'Gebremste Wiederherstellungsanfragen',
  'reset.invalid': 'Ungültige oder abgelaufene Passwortlinks',
  'auth.busy': 'Überlastete Anmeldung',
  'resource.throttled': 'Anfragen über dem Nutzungslimit',
  'resource.busy': 'Zu viele gleichzeitige aufwendige Anfragen',
};
export function SecurityEvents({ refreshKey }: { refreshKey: unknown }) {
  const { t } = useTranslation();
  const [events, setEvents] = useState<SecurityEvent[]>([]);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let active = true;
    void api<{ events: SecurityEvent[] }>('security-events')
      .then(result => {
        if (active) {
          setEvents(result.events);
          setError('');
        }
      })
      .catch(e => {
        if (active) {
          setError(
            e instanceof Error
              ? e.message
              : 'Sicherheitshinweise konnten nicht geladen werden.',
          );
        }
      });
    return () => {
      active = false;
    };
    // Both values deliberately trigger a new fetch after a refresh action.
    // oxlint-disable-next-line react/exhaustive-effect-dependencies
  }, [refreshKey, revision]);
  const alerts = events.filter(event => event.alerted);
  return (
    <section>
      <div className="title">
        <h2>
          <Trans>Sicherheitshinweise</Trans>
        </h2>
        <button
          className="quiet"
          onClick={() => setRevision(value => value + 1)}
        >
          <Trans>Aktualisieren</Trans>
        </button>
      </div>
      <p>
        <Trans>
          Fehlversuche werden je Quelle und Viertelstunde zusammengefasst. Hier
          erscheinen bis zu 100 Einträge aus den letzten sieben Tagen. Die
          gespeicherten Hinweise sind auf 2.048 Einträge begrenzt.
        </Trans>
      </p>
      {error && <p role="alert">{error}</p>}
      {alerts.length > 0 && (
        <p className="error" role="alert">
          <Trans>
            Auffällige Zugriffsversuche erkannt. Bitte die folgenden Warnungen
            prüfen.
          </Trans>
        </p>
      )}
      {!events.length && !error && (
        <p>
          <Trans>Noch keine Sicherheitsereignisse erfasst.</Trans>
        </p>
      )}
      <ul>
        {events.map(event => (
          <li key={`${event.kind}:${event.correlation}:${event.firstAt}`}>
            <strong>{t(labels[event.kind] || 'Sicherheitsereignis')}</strong> ·{' '}
            {event.count} · {new Date(event.lastAt).toLocaleString('de-DE')}
            {event.alerted && (
              <>
                {' '}
                · <Trans>Warnschwelle erreicht</Trans>
              </>
            )}
          </li>
        ))}
      </ul>
      <p>
        <Trans>
          Warnungen werden zusätzlich strukturiert im Serverprotokoll
          ausgegeben. Die Zustellung an eine externe Überwachung muss der
          Betreiber gesondert einrichten.
        </Trans>
      </p>
    </section>
  );
}
