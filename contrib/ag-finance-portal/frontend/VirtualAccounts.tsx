/* oxlint-disable actual/no-anchor-tag -- Receipt originals are authenticated downloads. */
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
    year === state.budgets.year
      ? state.budgets
      : selected?.year === year
        ? selected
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
      {ledger && (
        <section className="notice" aria-label={t('Verfügbares Jahresbudget')}>
          <h3>
            <Trans>
              Noch verfügbar im Budgetjahr {year}:{' '}
              {euro(ledger.annualAvailableCents)}
            </Trans>
          </h3>
          <p>
            <Trans>
              Bestätigte Zuschüsse für {year} abzüglich importierter
              Auszahlungen und reservierter offener Rechnungen. Auch noch keinem
              Budget zugeordnete Auszahlungen sind hier abgezogen; die
              Einzelkonten bleiben bis zur Zuordnung vorläufig.
            </Trans>
          </p>
          <p>
            <Trans>
              Bereits bestätigte Zuschüsse für spätere Budgetjahre:{' '}
              <strong>{euro(ledger.futureGrantCents)}</strong>. Diese sind im
              Jahresbudget {year} nicht enthalten. Der tatsächliche
              Bankkontostand wird separat angezeigt.
            </Trans>
          </p>
        </section>
      )}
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
              <details className="account-entries">
                <summary>
                  <Trans>Abbuchungen und offene Belege</Trans> ·{' '}
                  {account.entries.length}
                </summary>
                {!account.entries.length && (
                  <p>
                    <Trans>
                      Noch keine Abbuchungen oder reservierten Belege.
                    </Trans>
                  </p>
                )}
                <ul>
                  {account.entries.map((entry, index) => (
                    <li key={`${entry.transactionId || 'open'}-${index}`}>
                      <strong>
                        {entry.type === 'deposit-refund' ? (
                          <Trans>Pfand zurückgezahlt</Trans>
                        ) : entry.type === 'reservation' ? (
                          <Trans>Reserviert</Trans>
                        ) : entry.type === 'direct-expense' ? (
                          <Trans>
                            Bezahlt ohne Rechnung · Nachweisprüfung offen
                          </Trans>
                        ) : entry.type === 'bank-fee' ? (
                          <Trans>Kontoführungsgebühr</Trans>
                        ) : entry.type === 'repayment' ? (
                          <Trans>Rückzahlung</Trans>
                        ) : (
                          <Trans>Bezahlt</Trans>
                        )}{' '}
                        · {euro(-entry.amountCents)}
                      </strong>
                      <br />
                      {entry.date || t('Datum fehlt')} · {entry.payee}
                      <br />
                      {entry.notes}
                      <br />
                      {
                        state.config.costTags.find(
                          category => category.tag === entry.costTag,
                        )?.label
                      }
                      {entry.shared && (
                        <Trans>
                          {' '}
                          · Anteil der Gemeinschaftsausgabe 2:1:1:1
                        </Trans>
                      )}
                      {entry.documentIds.map(id => {
                        const doc = state.documents.find(doc => doc.id === id);
                        return doc ? (
                          <p key={id}>
                            <a href={`/api/documents/${id}/download`}>
                              {doc.name}
                            </a>
                          </p>
                        ) : null;
                      })}
                      {entry.type === 'bank-fee' &&
                        !entry.documentIds.length && (
                          <p>
                            <Trans>
                              Aus gebuchtem Bankumsatz; AG Allgemein ist bereits
                              belastet. Beleg noch nicht verknüpft.
                            </Trans>
                          </p>
                        )}
                    </li>
                  ))}
                </ul>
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
    </section>
  );
}
