/* oxlint-disable actual/no-anchor-tag -- Attachment downloads and document navigation use native links in this standalone application. */
import { useState } from 'react';
import { Trans } from 'react-i18next';

import type { Store } from '../src/store.ts';

import { api, euro } from './shared.ts';
export function YearReport() {
  const [year, setYear] = useState(() => new Date().getFullYear());
  const [check, setCheck] = useState<ReturnType<Store['fundingCheck']> | null>(
    null,
  );
  const [error, setError] = useState('');
  const [funds, setFunds] = useState<ReturnType<Store['fundExpenses']>>([]);
  const [loading, setLoading] = useState(false);
  async function load() {
    setLoading(true);
    setError('');
    try {
      const result = await api<{
        fundingCheck: ReturnType<Store['fundingCheck']>;
        fundExpenses: ReturnType<Store['fundExpenses']>;
      }>(`report?year=${year}`);
      setCheck(result.fundingCheck);
      setFunds(result.fundExpenses);
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Fehler');
    } finally {
      setLoading(false);
    }
  }
  return (
    <>
      <label>
        <Trans>Jahr</Trans>
        <input
          type="number"
          min="2020"
          max="2100"
          value={year}
          onChange={e => {
            setYear(Number(e.target.value));
            setCheck(null);
          }}
        />
      </label>
      <button className="quiet" disabled={loading} onClick={() => void load()}>
        <Trans>Förderzuordnungen prüfen</Trans>
      </button>
      {error && <p role="alert">{error}</p>}
      {check && (
        <>
          <h3>
            <Trans>Ausgaben nach Budget</Trans>
          </h3>
          <dl className="funds">
            {funds.map(fund => (
              <div key={fund.key}>
                <dt>{fund.name}</dt>
                <dd>{euro(fund.spentCents)}</dd>
              </div>
            ))}
          </dl>
          <p>
            <Trans>
              Enthält zugeordnete Beleganteile, Zahlungen ohne Rechnung mit
              externen Nachweisen und Bankgebühren aus AG Allgemein. Noch nicht
              zugeordnete andere Ausgaben fehlen in dieser Budgetaufteilung.
            </Trans>
          </p>
          <dl className="funds">
            <div>
              <dt>
                <Trans>Tatsächliche Kontoausgaben</Trans>
              </dt>
              <dd>{euro(check.outgoingCents)}</dd>
            </div>
            <div>
              <dt>
                <Trans>Positivliste: förderfähig zugeordnet</Trans>
              </dt>
              <dd>{euro(check.eligibleAssignedCents)}</dd>
            </div>
            <div>
              <dt>
                <Trans>Nicht förderfähig zugeordnet</Trans>
              </dt>
              <dd>{euro(check.ineligibleAssignedCents)}</dd>
            </div>
            <div>
              <dt>
                <Trans>Noch zu prüfen</Trans>
              </dt>
              <dd>{euro(check.needsReviewCents)}</dd>
            </div>
          </dl>
          <p>
            <Trans>
              Prüfstand nach aktueller Konfiguration. Nicht förderfähige
              Zahlungen bleiben vollständig in der Kontobuchhaltung erhalten.
              Dies ist noch keine abschließende Förderabrechnung.
            </Trans>
          </p>
        </>
      )}
      <a className="button" href={`/api/report?year=${year}`}>
        <Trans>Prüfliste herunterladen</Trans>
      </a>
      <a className="button" href={`/api/year-report.zip?year=${year}`}>
        <Trans>Jahresbericht mit Originalbelegen herunterladen (ZIP)</Trans>
      </a>
    </>
  );
}
