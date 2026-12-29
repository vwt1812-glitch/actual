import { useState } from 'react';
import { Trans } from 'react-i18next';

import type { Transaction } from '../src/domain.ts';

import { t } from './i18n.ts';
import { api, euro } from './shared.ts';
import type { State } from './shared.ts';

export function PendingExpense({
  state,
  transaction,
  busy,
  run,
}: {
  state: State;
  transaction: Transaction;
  busy: boolean;
  run: (work: () => Promise<unknown>) => Promise<void>;
}) {
  const [fund, setFund] = useState('');
  const [responsible, setResponsible] = useState('');
  const [reason, setReason] = useState('Rechnung wird nachgereicht');
  const [confirmed, setConfirmed] = useState(false);
  const saved = state.directExpenses.find(
    e => e.transactionId === transaction.id,
  );
  if (saved?.basis.kind === 'pending') {
    return (
      <section className="direct-expense">
        <h3>
          <Trans>Budget zugeordnet · Beleg folgt</Trans>
        </h3>
        <p>
          {state.config.funds.find(f => f.key === saved.fund)?.name} ·{' '}
          {euro(saved.amountCents)} ·{' '}
          {state.users.find(u => u.id === saved.responsible)?.name}
        </p>
        <p>{saved.evidence}</p>
        <p>
          <Trans>
            Kostenart und Rechnung fehlen noch. Passende Rechnungen diesem
            Budget zuordnen und gemeinsam mit der Zahlung verknüpfen. Das
            ersetzt diese vorläufige Zuordnung ohne doppelte Belastung.
          </Trans>
        </p>
        {state.user.role === 'admin' && (
          <>
            <label>
              <input
                type="checkbox"
                checked={confirmed}
                onChange={e => setConfirmed(e.target.checked)}
              />{' '}
              <Trans>Vorläufige Budgetzuordnung aufheben</Trans>
            </label>
            <button
              disabled={busy || !confirmed}
              onClick={() =>
                void run(() =>
                  api('direct-expenses/remove', {
                    id: saved.id,
                    transactionId: transaction.id,
                    version: saved.version,
                    expected: transaction,
                  }),
                )
              }
            >
              <Trans>Zuordnung aufheben</Trans>
            </button>
          </>
        )}
      </section>
    );
  }
  if (
    state.user.role !== 'admin' ||
    saved ||
    state.links.some(l => l.transactionId === transaction.id) ||
    state.repayments.some(r => r.transactionId === transaction.id) ||
    state.financing.fees.some(
      f => f.transaction.id === transaction.id && f.allocation,
    )
  ) {
    return null;
  }
  return (
    <details className="direct-expense">
      <summary>
        <Trans>Admin: Budget zuordnen · Beleg folgt</Trans>
      </summary>
      <p>
        <Trans>
          Die gebuchte Auszahlung belastet das Budget sofort. Rechnung,
          Kostenart und Förderprüfung bleiben offen.
        </Trans>
      </p>
      <label>
        <Trans>Budget</Trans>
        <select
          aria-label={t('Budget für vorläufige Zuordnung')}
          value={fund}
          onChange={e => {
            setFund(e.target.value);
            setResponsible('');
          }}
        >
          <option value="">
            <Trans>Bitte wählen</Trans>
          </option>
          {state.config.funds.map(f => (
            <option key={f.key} value={f.key}>
              {f.name}
            </option>
          ))}
        </select>
      </label>
      {fund !== state.config.funds[4].key && (
        <label>
          <Trans>Verantwortliche Person</Trans>
          <select
            aria-label={t('Verantwortliche Person für vorläufige Zuordnung')}
            value={responsible}
            onChange={e => setResponsible(e.target.value)}
          >
            <option value="">
              <Trans>Bitte wählen</Trans>
            </option>
            {state.users
              .filter(u => u.role === 'member' && u.defaultFund === fund)
              .map(u => (
                <option key={u.id} value={u.id}>
                  {u.name}
                </option>
              ))}
          </select>
        </label>
      )}
      <label>
        <Trans>Vermerk</Trans>
        <textarea
          maxLength={700}
          value={reason}
          onChange={e => setReason(e.target.value)}
        />
      </label>
      <button
        disabled={
          busy ||
          !fund ||
          (fund !== state.config.funds[4].key && !responsible) ||
          reason.trim().length < 5
        }
        onClick={() =>
          void run(() =>
            api('pending-expenses', {
              transactionId: transaction.id,
              expected: transaction,
              fund,
              responsible,
              reason,
            }),
          )
        }
      >
        <Trans>Budget jetzt belasten · Beleg folgt</Trans>
      </button>
    </details>
  );
}
