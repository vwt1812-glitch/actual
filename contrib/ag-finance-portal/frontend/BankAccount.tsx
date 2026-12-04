import { useState } from 'react';
import { Trans } from 'react-i18next';

import { api, euro } from './shared.ts';
import type { State } from './shared.ts';

export function BankAccount({
  state,
  busy,
  run,
}: {
  state: State;
  busy: boolean;
  run: (work: () => Promise<unknown>) => Promise<void>;
}) {
  const [opening, setOpening] = useState('');
  const account = state.bankAccount;
  return (
    <section>
      <h2>
        <Trans>Gesamtkonto der AG</Trans>
      </h2>
      {account.balanceCents !== null ? (
        <p className="bank-balance">
          <strong>{euro(account.balanceCents)}</strong>
          <br />
          <Trans>Buchungsstand:</Trans> {account.lastBookingDate || '–'}
        </p>
      ) : (
        <p>
          <Trans>
            Für den vollständigen Kontostand fehlt noch der bestätigte
            Anfangssaldo.
          </Trans>
        </p>
      )}
      <details className="bank-calculation">
        <summary>
          <Trans>Berechnung und Importumfang</Trans>
        </summary>
        <dl className="funds">
          <div>
            <dt>
              <Trans>Bestätigter Anfangssaldo bei Kontoeröffnung</Trans>
            </dt>
            <dd>
              {account.openingCents === null ? '–' : euro(account.openingCents)}
            </dd>
          </div>
          <div>
            <dt>
              <Trans>Summe der importierten gebuchten Umsätze</Trans>
            </dt>
            <dd>{euro(account.importedNetCents)}</dd>
          </div>
        </dl>
        <p>
          {account.transactionCount}{' '}
          <Trans>
            gebuchte Umsätze. Vorgemerkte Umsätze sind nicht enthalten. Der
            Stand wird aus dem bestätigten Anfangssaldo und der importierten
            Kontohistorie berechnet; neue CSV-Importe aktualisieren ihn ohne
            Doppelzählung.
          </Trans>
        </p>
      </details>
      {state.user.role === 'admin' && (
        <details>
          <summary>
            <Trans>Anfangssaldo prüfen oder korrigieren</Trans>
          </summary>
          <p>
            <Trans>
              Hier den tatsächlichen Kontostand vor dem allerersten importierten
              Umsatz eintragen. Das ist keine zusätzliche Einnahme und verändert
              die virtuellen Zuschussbudgets nicht.
            </Trans>
          </p>
          <label>
            <Trans>Anfangssaldo in Euro</Trans>
            <input
              value={opening}
              inputMode="decimal"
              onChange={event => setOpening(event.target.value)}
              placeholder="0,00"
            />
          </label>
          <button
            disabled={busy || !opening}
            onClick={() =>
              void run(async () => {
                await api('bank-opening-balance', {
                  amount: opening,
                  version: account.version,
                  signature: account.signature,
                });
                setOpening('');
              })
            }
          >
            <Trans>Bestätigten Anfangssaldo speichern</Trans>
          </button>
        </details>
      )}
    </section>
  );
}
