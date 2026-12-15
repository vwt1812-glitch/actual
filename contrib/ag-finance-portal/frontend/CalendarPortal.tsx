import { useState } from 'react';
import { Trans } from 'react-i18next';

import type { User } from '../src/domain.ts';

import { OfficeCalendar } from './OfficeCalendar.tsx';
import { PasswordSettings } from './PasswordSettings.tsx';
import { api } from './shared.ts';

export function CalendarPortal({
  user,
  onSessionEnded,
}: {
  user: User;
  onSessionEnded: (message?: string) => void;
}) {
  const [accountOpen, setAccountOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function logout() {
    setBusy(true);
    setError('');
    try {
      await api('logout', {});
      onSessionEnded();
    } catch (e) {
      if (e instanceof Error && 'status' in e && e.status === 401) {
        onSessionEnded();
      } else {
        setError(e instanceof Error ? e.message : 'Abmelden fehlgeschlagen');
      }
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <header>
        <div className="brand">
          <Trans>Bunte AG</Trans>{' '}
          <span>
            <Trans>Bürokalender</Trans>
          </span>
        </div>
        <div>
          <button
            className="account-name"
            onClick={() => setAccountOpen(value => !value)}
          >
            {user.name} · <Trans>Passwort und Konto</Trans>
          </button>{' '}
          <button
            className="quiet"
            disabled={busy}
            onClick={() => void logout()}
          >
            <Trans>Abmelden</Trans>
          </button>
        </div>
      </header>
      <main>
        <h1>
          <Trans>Bürokalender</Trans>
        </h1>
        <p>
          <Trans>
            Dein Mitarbeiterzugang gilt ausschließlich für den Bürokalender. Du
            kannst freie Zeiten buchen sowie eigene und freigegebene
            Reservierungen deiner Gruppe bearbeiten und stornieren.
          </Trans>
        </p>
        {error && <p role="alert">{error}</p>}
        {accountOpen && (
          <section>
            <h2>
              <Trans>Persönliches Passwort ändern</Trans>
            </h2>
            <PasswordSettings
              onChanged={() =>
                onSessionEnded('Passwort geändert. Bitte erneut anmelden.')
              }
            />
          </section>
        )}
        <OfficeCalendar user={user} refreshKey={user.id} />
      </main>
      <footer>
        <Trans>Bunte AG · Gemeinsamer Bürokalender</Trans>
      </footer>
    </>
  );
}
