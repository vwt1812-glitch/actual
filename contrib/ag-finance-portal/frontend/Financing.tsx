import { useState } from 'react';
import { Trans } from 'react-i18next';

import { t } from './i18n.ts';
import { api, euro } from './shared.ts';
import type { State } from './shared.ts';

export function Financing({
  state,
  busy = false,
  run,
}: {
  state: State;
  busy?: boolean;
  run?: (work: () => Promise<unknown>) => Promise<void>;
}) {
  const [incomes, setIncomes] = useState<Record<string, string>>({});
  const [expense, setExpense] = useState('');
  const admin = state.user.role === 'admin' && !!run;
  function save(
    transactionId: string,
    rule: { period?: string | null; bankFee?: boolean },
  ) {
    const expected = state.transactions.find(t => t.id === transactionId);
    if (run && expected) {
      void run(async () => {
        await api('financial-rule', {
          transactionId,
          expected,
          version: state.financing.version,
          rule,
        });
        setIncomes({});
        setExpense('');
      });
    }
  }
  return (
    <section>
      <h2>
        <Trans>Stadtzuschüsse und Bankgebühren</Trans>
      </h2>
      {state.config.grantRecurringFrom && (
        <p>
          <Trans>Laufender Monatszuschuss ab</Trans>{' '}
          {state.config.grantRecurringFrom}:{' '}
          {euro(
            state.config.funds.reduce(
              (sum, fund) => sum + fund.monthlyCents,
              0,
            ),
          )}{' '}
          <Trans>
            pro Monat. Der nächste Fördermonat ist bereits für Vorauszahlungen
            verfügbar. Zahlungseingänge werden anhand der importierten Buchungen
            bestätigt; das Buchungsdatum bleibt unverändert.
          </Trans>
        </p>
      )}
      {state.financing.periods.map(period => (
        <div
          key={period.key}
          role="group"
          aria-label={`${period.from} – ${period.through}`}
        >
          <h3>
            {period.from} – {period.through}
          </h3>
          {period.isUpcoming && (
            <p>
              <Trans>
                Kommender Fördermonat · Eine Zahlung aus dem Vormonat kann
                bereits zugeordnet werden.
              </Trans>
            </p>
          )}
          {period.from === '2026-05' && period.through === '2026-11' && (
            <p>
              <Trans>Einmalige rückwirkende Zahlung im November 2026.</Trans>
            </p>
          )}
          <p>
            {period.months.length} <Trans>Monate · Erwarteter Zuschuss:</Trans>{' '}
            {euro(period.expectedCents)}
          </p>
          <dl className="funds">
            {period.funds.map(f => (
              <div key={f.key}>
                <dt>{f.name}</dt>
                <dd>{euro(f.periodCents)}</dd>
              </div>
            ))}
          </dl>
          <p>
            <Trans>Mit importierten Zahlungen bestätigt:</Trans>{' '}
            {euro(period.receivedCents)}
            <br />
            <Trans>Noch nicht zugeordnet:</Trans> {euro(period.remainingCents)}
          </p>
          <p>
            <Trans>
              Der Förderzeitraum bleibt vom Buchungsdatum der Sammelzahlung
              getrennt. Es werden keine zusätzlichen Kontoumsätze erzeugt.
            </Trans>
          </p>
          {period.transactionIds.map(id => (
            <p key={id}>
              {state.transactions.find(t => t.id === id)?.date} ·{' '}
              {state.transactions.find(t => t.id === id)?.payee}
              {admin && (
                <button
                  className="quiet"
                  disabled={busy}
                  onClick={() => save(id, { period: null })}
                >
                  <Trans>Zuschusszuordnung lösen</Trans>
                </button>
              )}
            </p>
          ))}
          {admin && (
            <>
              <label>
                <Trans>Eingegangenen Stadtzuschuss auswählen</Trans>
                <select
                  aria-label={t('Eingegangenen Stadtzuschuss auswählen')}
                  value={incomes[period.key] || ''}
                  onChange={event =>
                    setIncomes({ ...incomes, [period.key]: event.target.value })
                  }
                >
                  <option value="">
                    <Trans>Bitte wählen</Trans>
                  </option>
                  {state.transactions
                    .filter(
                      t =>
                        t.amountCents > 0 &&
                        !state.financing.periods.some(p =>
                          p.transactionIds.includes(t.id),
                        ),
                    )
                    .map(t => (
                      <option key={t.id} value={t.id}>
                        {t.date} · {t.payee} · {euro(t.amountCents)}
                      </option>
                    ))}
                </select>
              </label>
              <button
                disabled={busy || !incomes[period.key]}
                onClick={() =>
                  save(incomes[period.key], { period: period.key })
                }
              >
                <Trans>Zahlung diesem Förderzeitraum zuordnen</Trans>
              </button>
            </>
          )}
        </div>
      ))}
      <h3>
        <Trans>Bankgebühren aus AG Allgemein</Trans>
      </h3>
      <p>
        <Trans>
          Eindeutig bezeichnete Kontoführungsgebühren und Entgeltabrechnungen
          belasten automatisch AG Allgemein. Es werden nur tatsächlich
          importierte Gebühren berücksichtigt; fehlende Monate werden nicht
          geschätzt. Beleg und Förderfähigkeit bleiben separat zu prüfen.
        </Trans>
      </p>
      {state.financing.fees.length === 0 && (
        <p>
          <Trans>Noch keine Bankgebühren erkannt.</Trans>
        </p>
      )}
      {state.financing.fees.map(({ transaction, allocation }) => (
        <div className="bank-row financing-fee" key={transaction.id}>
          <p>
            {transaction.date} · {transaction.payee}
            <br />
            {transaction.notes}
            <br />
            {euro(transaction.amountCents)} ·{' '}
            {allocation ? (
              <Trans>AG Allgemein</Trans>
            ) : (
              <Trans>Keine Bankgebühr</Trans>
            )}
          </p>
          {admin && (
            <button
              className="quiet"
              disabled={busy}
              onClick={() => save(transaction.id, { bankFee: !allocation })}
            >
              {allocation ? (
                <Trans>Fehlerkennung korrigieren</Trans>
              ) : (
                <Trans>Als Bankgebühr zuordnen</Trans>
              )}
            </button>
          )}
        </div>
      ))}
      {admin && (
        <>
          <label>
            <Trans>Weitere Bankgebühr manuell auswählen</Trans>
            <select
              aria-label={t('Weitere Bankgebühr manuell auswählen')}
              value={expense}
              onChange={event => setExpense(event.target.value)}
            >
              <option value="">
                <Trans>Bitte wählen</Trans>
              </option>
              {state.transactions
                .filter(
                  t =>
                    t.amountCents < 0 &&
                    !state.financing.fees.some(
                      f => f.transaction.id === t.id && f.allocation,
                    ),
                )
                .map(t => (
                  <option key={t.id} value={t.id}>
                    {t.date} · {t.payee} · {euro(t.amountCents)}
                  </option>
                ))}
            </select>
          </label>
          <button
            disabled={busy || !expense}
            onClick={() => save(expense, { bankFee: true })}
          >
            <Trans>Bankgebühr AG Allgemein zuordnen</Trans>
          </button>
        </>
      )}
    </section>
  );
}
