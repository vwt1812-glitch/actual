import { useState } from 'react';
import { Trans } from 'react-i18next';

import { api, euro } from './shared.ts';
import type { State } from './shared.ts';

export function Repayments({
  state,
  busy,
  run,
}: {
  state: State;
  busy: boolean;
  run: (work: () => Promise<unknown>) => Promise<void>;
}) {
  const [year, setYear] = useState(state.budgets.year - 1);
  const [id, setId] = useState('');
  const [amounts, setAmounts] = useState<Record<string, number>>({});
  const transaction = state.transactions.find(
    transaction => transaction.id === id,
  );
  const total = Object.values(amounts).reduce((sum, amount) => sum + amount, 0);
  return (
    <section>
      <h2>
        <Trans>Rückzahlungen für ein Vorjahr erfassen</Trans>
      </h2>
      <p>
        <Trans>
          Erst nach Prüfung des Jahresberichts und nach tatsächlicher
          Rückzahlung einen importierten Bankumsatz auswählen. Hier wird keine
          Überweisung ausgelöst. Die Rückzahlung belastet das neue Jahresbudget
          nicht.
        </Trans>
      </p>
      <label>
        <Trans>Abzurechnendes Vorjahr</Trans>
        <input
          type="number"
          min="2020"
          max={state.budgets.year - 1}
          value={year}
          onChange={event => setYear(Number(event.target.value))}
        />
      </label>
      <label>
        <Trans>Bereits gebuchte Rückzahlung</Trans>
        <select value={id} onChange={event => setId(event.target.value)}>
          <option value="">
            <Trans>Bitte wählen</Trans>
          </option>
          {state.transactions
            .filter(
              transaction =>
                transaction.amountCents < 0 &&
                !state.links.some(
                  link => link.transactionId === transaction.id,
                ) &&
                !state.repayments.some(
                  row => row.transactionId === transaction.id,
                ) &&
                !state.financing.fees.some(
                  row =>
                    row.transaction.id === transaction.id && row.allocation,
                ),
            )
            .map(transaction => (
              <option key={transaction.id} value={transaction.id}>
                {transaction.date} · {transaction.payee} ·{' '}
                {euro(transaction.amountCents)}
              </option>
            ))}
        </select>
      </label>
      <div className="formgrid">
        {state.config.funds.map(fund => (
          <label key={fund.key}>
            {fund.name} · <Trans>Rückzahlungsanteil in Cent</Trans>
            <input
              type="number"
              min="0"
              step="1"
              value={amounts[fund.key] || ''}
              onChange={event =>
                setAmounts({
                  ...amounts,
                  [fund.key]: Number(event.target.value),
                })
              }
            />
          </label>
        ))}
      </div>
      <p>
        <Trans>Summe:</Trans> {euro(total)} · <Trans>Bankbetrag:</Trans>{' '}
        {euro(transaction ? -transaction.amountCents : 0)}
      </p>
      <button
        disabled={
          busy ||
          !transaction ||
          total !== -transaction.amountCents ||
          total <= 0
        }
        onClick={() =>
          void run(async () => {
            await api('repayments', {
              transactionId: id,
              expected: transaction,
              year,
              parts: Object.entries(amounts)
                .filter(([, amountCents]) => amountCents > 0)
                .map(([fund, amountCents]) => ({ fund, amountCents })),
            });
            setId('');
            setAmounts({});
          })
        }
      >
        <Trans>Bereits erfolgte Rückzahlung zuordnen</Trans>
      </button>
    </section>
  );
}
