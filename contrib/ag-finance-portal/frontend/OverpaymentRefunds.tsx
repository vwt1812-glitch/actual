import { useState } from 'react';
import { Trans } from 'react-i18next';

import { t } from './i18n.ts';
import { api, euro } from './shared.ts';
import type { State } from './shared.ts';
export function OverpaymentRefunds({
  state,
  busy,
  run,
}: {
  state: State;
  busy: boolean;
  run: (work: () => Promise<unknown>) => Promise<void>;
}) {
  const [sourceId, setSource] = useState(''),
    [incomeId, setIncome] = useState(''),
    [reason, setReason] = useState('Überzahlung zur Rechnung zurückgezahlt'),
    [remove, setRemove] = useState('');
  const source = state.overpaymentSources.find(
    s => s.transaction.id === sourceId,
  );
  const known = new Set([
    ...state.financing.periods.flatMap(p => p.transactionIds),
    ...state.depositRefunds.map(r => r.transactionId),
    ...state.overpaymentRefunds.map(r => r.transactionId),
  ]);
  const available = state.transactions.filter(
    t => t.amountCents > 0 && !known.has(t.id),
  );
  const incoming = available.find(t => t.id === incomeId);
  if (state.user.role !== 'admin' && !state.overpaymentRefunds.length) {
    return null;
  }
  return (
    <section>
      <h2>
        <Trans>Rückzahlungen von Überzahlungen</Trans>
      </h2>
      <p>
        <Trans>
          Ein tatsächlicher Zahlungseingang kann den unbelegten Mehrbetrag einer
          Auszahlung ausgleichen. Die Rechnung und ihre Budgetbelastung bleiben
          unverändert. Dies ist keine Pfandrückzahlung und kein Stadtzuschuss.
        </Trans>
      </p>
      {state.user.role === 'admin' && (
        <details>
          <summary>
            <Trans>Admin: Überzahlung ausgleichen</Trans>
          </summary>
          <label>
            <Trans>Ursprüngliche Auszahlung mit Mehrbetrag</Trans>
            <select
              aria-label={t('Ursprüngliche Auszahlung mit Mehrbetrag')}
              value={sourceId}
              onChange={e => setSource(e.target.value)}
            >
              <option value="">
                <Trans>Bitte wählen</Trans>
              </option>
              {state.overpaymentSources.map(s => (
                <option key={s.transaction.id} value={s.transaction.id}>
                  {s.transaction.date} · {s.transaction.payee} ·{' '}
                  {euro(-s.transaction.amountCents)} · <Trans>Mehrbetrag</Trans>
                  : {euro(s.remainingCents)}
                </option>
              ))}
            </select>
          </label>
          <label>
            <Trans>Eingegangener Fehlerausgleich</Trans>
            <select
              aria-label={t('Eingegangener Fehlerausgleich')}
              value={incomeId}
              onChange={e => setIncome(e.target.value)}
            >
              <option value="">
                <Trans>Bitte wählen</Trans>
              </option>
              {available.map(t => (
                <option key={t.id} value={t.id}>
                  {t.date} · {t.payee} · {euro(t.amountCents)}
                </option>
              ))}
            </select>
          </label>
          <label>
            <Trans>Grund der Rückzahlung</Trans>
            <input
              maxLength={700}
              value={reason}
              onChange={e => setReason(e.target.value)}
            />
          </label>
          <button
            disabled={
              busy ||
              !source ||
              !incoming ||
              incoming.amountCents > source.remainingCents ||
              reason.trim().length < 5
            }
            onClick={() =>
              void run(async () => {
                await api('overpayment-refunds', {
                  transactionId: incoming!.id,
                  expected: incoming,
                  sourceTransactionId: source!.transaction.id,
                  expectedSource: source!.transaction,
                  documents: source!.documents,
                  reason,
                });
                setIncome('');
                setSource('');
              })
            }
          >
            <Trans>Überzahlungsrückzahlung verbuchen</Trans>
          </button>
        </details>
      )}
      {state.overpaymentRefunds.map(r => (
        <article key={r.id}>
          <p>
            {r.date} · {r.payee} · {euro(r.amountCents)} ·{' '}
            <Trans>Auszahlung vom</Trans> {r.sourceDate}
          </p>
          <p>{r.reason}</p>
          {state.user.role === 'admin' && (
            <>
              <label>
                <input
                  type="checkbox"
                  checked={remove === r.id}
                  onChange={e => setRemove(e.target.checked ? r.id : '')}
                />
                <Trans>
                  Diesen Fehlerausgleich aufheben; Bankumsätze bleiben erhalten
                </Trans>
              </label>
              <button
                disabled={busy || remove !== r.id}
                onClick={() =>
                  void run(async () => {
                    await api('overpayment-refunds/remove', {
                      transactionId: r.transactionId,
                      id: r.id,
                      version: r.version,
                      expected: state.transactions.find(
                        t => t.id === r.transactionId,
                      ),
                    });
                    setRemove('');
                  })
                }
              >
                <Trans>Fehlerausgleich aufheben</Trans>
              </button>
            </>
          )}
        </article>
      ))}
    </section>
  );
}
