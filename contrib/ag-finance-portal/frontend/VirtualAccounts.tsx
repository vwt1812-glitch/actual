import { useState } from 'react';
import { Trans } from 'react-i18next';

import type { Store } from '../src/store.ts';

import { t } from './i18n.ts';
import { api, euro } from './shared.ts';
import type { State } from './shared.ts';

export function VirtualAccounts({ state }: { state: State }) {
  const [selected, setSelected] = useState<ReturnType<
    Store['accounts']
  > | null>(null);
  const [chosenYear, setYear] = useState<number | null>(null);
  const year = chosenYear ?? state.budgets.year;
  const [error, setError] = useState('');
  const ledger =
    selected?.year === year
      ? selected
      : year === state.budgets.year
        ? state.budgets
        : null;
  async function load(value: number) {
    setYear(value);
    setError('');
    try {
      setSelected(await api(`accounts?year=${value}`));
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Fehler');
    }
  }
  return (
    <section>
      <h2>
        <Trans>Virtuelle Konten</Trans> · {year}
      </h2>
      <label>
        <Trans>Budgetjahr anzeigen</Trans>
        <input
          aria-label={t('Budgetjahr anzeigen')}
          type="number"
          min="2020"
          max="2099"
          value={year}
          onChange={event => void load(Number(event.target.value))}
        />
      </label>
      <p>
        <Trans>
          Jedes Jahr beginnt ohne Guthabenübertrag. Bestätigte Zuschüsse erhöhen
          das jeweilige Jahresbudget. Offene Rechnungen reservieren Geld;
          bezahlte Rechnungen und Bankgebühren belasten es endgültig.
        </Trans>
      </p>
      {error && <p role="alert">{error}</p>}
      {ledger?.balancesAreProvisional && (
        <p className="notice">
          <Trans>
            Kontostände sind vorläufig: Noch nicht zugeordnete Zahlungseingänge
          </Trans>{' '}
          {euro(ledger.unassignedIncomeCents)} ·{' '}
          <Trans>Auszahlungen ohne vollständige Belegzuordnung</Trans>{' '}
          {euro(ledger.unassignedOutgoingCents)}.
        </p>
      )}
      {ledger ? (
        <div className="virtual-accounts">
          {ledger.accounts.map(account => (
            <article key={account.key}>
              <h3>{account.name}</h3>
              <dl>
                <dt>
                  <Trans>Verfügbar</Trans>
                </dt>
                <dd className="amount">{euro(account.availableCents)}</dd>
              </dl>
              <details>
                <summary>
                  <Trans>Kontodetails</Trans>
                </summary>
                <dl>
                  <dt>
                    <Trans>Bestätigte Zuschüsse</Trans>
                  </dt>
                  <dd>{euro(account.creditedCents)}</dd>
                  <dt>
                    <Trans>Bezahlt</Trans>
                  </dt>
                  <dd>{euro(account.spentCents)}</dd>
                  <dt>
                    <Trans>Für offene Belege reserviert</Trans>
                  </dt>
                  <dd>{euro(account.reservedCents)}</dd>
                </dl>
              </details>
              {year < state.budgets.year && (
                <p>
                  <Trans>Rückzahlungsvorschlag, noch zu prüfen:</Trans>{' '}
                  {euro(account.repaymentOutstandingCents)}
                </p>
              )}
            </article>
          ))}
        </div>
      ) : (
        <p>
          <Trans>Jahreskonto wird geladen.</Trans>
        </p>
      )}
      {ledger && (
        <p>
          <Trans>Saldo der importierten Bankumsätze:</Trans>{' '}
          {euro(ledger.importedBankNetCents)}.{' '}
          <Trans>
            Ein historischer Anfangsbestand ist darin nicht enthalten; dies ist
            noch kein mit der Bank abgeglichener Kontostand.
          </Trans>
        </p>
      )}
    </section>
  );
}
