import { useState } from 'react';
import { Trans } from 'react-i18next';

import { api, euro } from './shared.ts';
import type { State } from './shared.ts';
import { UserSettings } from './UserSettings.tsx';
export function Admin({
  state,
  busy,
  run,
}: {
  state: State;
  busy: boolean;
  run: (work: () => Promise<unknown>) => Promise<void>;
}) {
  const [audit, setAudit] = useState<unknown>(null);
  const [transactionId, setTransactionId] = useState('');
  const [plan, setPlan] = useState<unknown>(null);
  return (
    <>
      <section>
        <h2>
          <Trans>Umsätze einlesen</Trans>
        </h2>
        <p>
          <Trans>
            Die Bankautorisierung erfolgt ausschließlich in Actual. Ein
            eingerichteter Import läuft alle sechs Stunden.
          </Trans>
        </p>
        <button
          disabled={busy}
          onClick={() => void run(() => api('import/actual', {}))}
        >
          <Trans>Eingerichteten Actual-Import starten</Trans>
        </button>
        <label>
          <Trans>CSV als Rückfalloption</Trans>
          <input
            type="file"
            accept=".csv,text/csv"
            disabled={busy}
            onChange={e => {
              const file = e.target.files?.[0];
              if (file) {
                void run(async () => {
                  const response = await fetch('/api/import/csv', {
                    method: 'POST',
                    headers: { 'x-portal-request': '1' },
                    body: file,
                  });
                  const result = await response.json();
                  if (!response.ok) throw new Error(result.error);
                });
              }
            }}
          />
        </label>
        <p>
          <Trans>
            Spalten: id;date;amountCents;payee;notes;iban. CAMT-Dateien können
            über den vorhandenen Actual-Import eingelesen werden.
          </Trans>
        </p>
      </section>
      <section>
        <h2>
          <Trans>Konten und Standardgruppierungen</Trans>
        </h2>
        {state.users.map(u => (
          <UserSettings
            key={u.id}
            user={u}
            state={state}
            busy={busy}
            run={run}
          />
        ))}
      </section>
      <section>
        <h2>
          <Trans>Zuordnung für Actual vorbereiten</Trans>
        </h2>
        <p>
          <Trans>
            Der Entwurf enthält Kategorien und Positivlisten-Tags. Prüfen und
            vorerst manuell in Actual übernehmen; bestehende Splits bleiben
            geschützt.
          </Trans>
        </p>
        <label>
          <Trans>Vollständig belegter Umsatz</Trans>
          <select
            value={transactionId}
            onChange={event => {
              setTransactionId(event.target.value);
              setPlan(null);
            }}
          >
            <option value="">
              <Trans>Bitte wählen</Trans>
            </option>
            {state.transactions
              .filter(transaction => transaction.amountCents < 0)
              .map(transaction => (
                <option key={transaction.id} value={transaction.id}>
                  {transaction.date} · {transaction.payee} ·{' '}
                  {euro(transaction.amountCents)}
                </option>
              ))}
          </select>
        </label>
        <button
          className="quiet"
          disabled={busy || !transactionId}
          onClick={() =>
            void run(async () =>
              setPlan(
                await api(
                  `actual-plan?transactionId=${encodeURIComponent(transactionId)}`,
                ),
              ),
            )
          }
        >
          <Trans>Entwurf prüfen</Trans>
        </button>
        {plan !== null && <pre>{JSON.stringify(plan, null, 2)}</pre>}
      </section>
      <section>
        <h2>
          <Trans>Änderungsprotokoll</Trans>
        </h2>
        <button
          className="quiet"
          onClick={() => void run(async () => setAudit(await api('audit')))}
        >
          <Trans>Protokoll laden</Trans>
        </button>
        {audit !== null && <pre>{JSON.stringify(audit, null, 2)}</pre>}
      </section>
    </>
  );
}
