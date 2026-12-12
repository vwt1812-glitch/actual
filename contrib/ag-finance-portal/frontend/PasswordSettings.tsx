import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { Trans } from 'react-i18next';

import { api } from './shared.ts';

export function PasswordSettings({ onChanged }: { onChanged: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [account, setAccount] = useState<{
    emailHint: string;
    mailResetEnabled: boolean;
  } | null>(null);
  useEffect(() => {
    void api<{ emailHint: string; mailResetEnabled: boolean }>('account')
      .then(setAccount)
      .catch(() => undefined);
  }, []);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    setError('');
    if (data.get('password') !== data.get('confirm')) {
      setError('Die neuen Passwörter stimmen nicht überein.');
      return;
    }
    setBusy(true);
    try {
      await api('password/change', {
        currentPassword: data.get('currentPassword'),
        password: data.get('password'),
      });
      form.reset();
      onChanged();
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : 'Passwortänderung fehlgeschlagen',
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="password-form" onSubmit={submit}>
      <p>
        <Trans>
          Mindestens 15 Zeichen. Verwende ein eigenes Passwort oder einen
          Passwortmanager. Nach der Änderung werden alle bisherigen Sitzungen
          abgemeldet.
        </Trans>
      </p>
      <label>
        <Trans>Bisheriges Passwort</Trans>
        <input
          name="currentPassword"
          type="password"
          autoComplete="current-password"
          required
          maxLength={256}
          disabled={busy}
        />
      </label>
      <label>
        <Trans>Neues Passwort</Trans>
        <input
          name="password"
          type="password"
          autoComplete="new-password"
          required
          minLength={15}
          maxLength={256}
          disabled={busy}
        />
      </label>
      <label>
        <Trans>Neues Passwort wiederholen</Trans>
        <input
          name="confirm"
          type="password"
          autoComplete="new-password"
          required
          minLength={15}
          maxLength={256}
          disabled={busy}
        />
      </label>
      {account && (
        <p>
          {account.emailHint ? (
            <>
              <Trans>Hinterlegte Adresse:</Trans> {account.emailHint}.{' '}
            </>
          ) : null}
          {account.mailResetEnabled ? (
            <Trans>Passwort-Reset per Mail ist aktiviert.</Trans>
          ) : (
            <Trans>
              Passwort-Reset per Mail ist noch nicht aktiviert. Eine
              Wiederherstellung ist vorerst nur über den Administrator möglich.
            </Trans>
          )}
        </p>
      )}
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      <button disabled={busy}>
        <Trans>Passwort sicher ändern</Trans>
      </button>
    </form>
  );
}

export function PasswordRecovery({
  token,
  onBack,
}: {
  token: string;
  onBack: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [mailEnabled, setMailEnabled] = useState<boolean | null>(null);
  useEffect(() => {
    void api<{ mailResetEnabled: boolean }>('auth-options')
      .then(result => setMailEnabled(result.mailResetEnabled))
      .catch(() => setMailEnabled(false));
  }, []);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    setError('');
    setMessage('');
    if (token && data.get('password') !== data.get('confirm')) {
      setError('Die Passwörter stimmen nicht überein.');
      return;
    }
    setBusy(true);
    try {
      if (token) {
        await api('password-reset/confirm', {
          token,
          password: data.get('password'),
        });
        setMessage(
          'Passwort wurde geändert. Bitte mit dem neuen Passwort anmelden.',
        );
      } else {
        const result = await api<{ message: string }>(
          'password-reset/request',
          { name: data.get('name') },
        );
        setMessage(result.message);
      }
      form.reset();
    } catch (error) {
      setError(
        error instanceof Error ? error.message : 'Anfrage fehlgeschlagen',
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="login">
      <h1>
        <Trans>Passwort zurücksetzen</Trans>
      </h1>
      {!token && mailEnabled === false ? (
        <p>
          <Trans>
            Der Mailversand ist noch nicht eingerichtet. Bitte wende dich für
            einen neuen Zugang an den Administrator.
          </Trans>
        </p>
      ) : (
        <form onSubmit={submit}>
          {token ? (
            <>
              <label>
                <Trans>Neues Passwort</Trans>
                <input
                  name="password"
                  type="password"
                  autoComplete="new-password"
                  minLength={15}
                  maxLength={256}
                  required
                  disabled={busy || !!message}
                />
              </label>
              <label>
                <Trans>Neues Passwort wiederholen</Trans>
                <input
                  name="confirm"
                  type="password"
                  autoComplete="new-password"
                  minLength={15}
                  maxLength={256}
                  required
                  disabled={busy || !!message}
                />
              </label>
            </>
          ) : (
            <label>
              <Trans>Benutzername</Trans>
              <input
                name="name"
                autoComplete="username"
                maxLength={80}
                required
                disabled={busy}
              />
            </label>
          )}
          <button
            disabled={busy || !!message || (!token && mailEnabled !== true)}
          >
            {token ? (
              <Trans>Neues Passwort speichern</Trans>
            ) : (
              <Trans>Reset-Link anfordern</Trans>
            )}
          </button>
        </form>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {message && (
        <p className="notice" role="status">
          {message}
        </p>
      )}
      <button className="quiet" disabled={busy} onClick={onBack}>
        <Trans>Zur Anmeldung</Trans>
      </button>
    </main>
  );
}
