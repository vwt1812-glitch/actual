import { useState } from 'react';
import { Trans } from 'react-i18next';

import type { Transaction } from '../src/domain.ts';

import { LinkedReceipts } from './LinkedReceipts.tsx';
import { api, euro } from './shared.ts';
import type { State } from './shared.ts';

export function TransactionReceipts({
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
  const [selected, setSelected] = useState<string[]>([]);
  const pending = state.directExpenses.find(
    e => e.transactionId === transaction.id && e.basis.kind === 'pending',
  );
  const eligible = state.documents.filter(
    doc =>
      doc.assignment &&
      (!pending ||
        (doc.assignment.kind !== 'shared' &&
          doc.assignment.fund === pending.fund)) &&
      doc.fields.amountCents &&
      !doc.published &&
      doc.state !== 'budget-blocked' &&
      (doc.owner === state.user.id || state.user.role === 'admin') &&
      !state.links.some(link => link.document === doc.id),
  );
  const sum = eligible
    .filter(doc => selected.includes(doc.id))
    .reduce((total, doc) => total + (doc.fields.amountCents || 0), 0);
  const existing = state.links.filter(
    link => link.transactionId === transaction.id,
  );
  const covered = existing.reduce((total, link) => total + link.amount, 0);
  const returned = state.overpaymentRefunds
    .filter(r => r.sourceTransactionId === transaction.id)
    .reduce((sum, r) => sum + r.amountCents, 0);
  const fee = state.financing.fees.find(
    row => row.transaction.id === transaction.id,
  )?.allocation;
  return (
    <div className="transaction-receipts">
      {fee && (
        <p>
          <Trans>Kontoführungsgebühr · belastet</Trans>{' '}
          {state.config.funds.find(fund => fund.key === fee.fund)?.name} ·{' '}
          {euro(-transaction.amountCents)}
        </p>
      )}
      <LinkedReceipts state={state} transactionId={transaction.id} />
      {returned > 0 && (
        <p>
          <Trans>Überzahlung zurückerhalten:</Trans> {euro(returned)} ·{' '}
          <Trans>Die Rechnungsbeträge bleiben unverändert.</Trans>
        </p>
      )}
      <details>
        <summary>
          <Trans>Belegprüfung:</Trans> {euro(covered)}{' '}
          {returned > 0 && (
            <>
              {' '}
              + {euro(returned)} <Trans>Rückzahlung</Trans>
            </>
          )}{' '}
          / {euro(-transaction.amountCents)} ·{' '}
          {covered + returned === -transaction.amountCents ? (
            <Trans>Summe stimmt</Trans>
          ) : (
            <Trans>Belege fehlen oder Summe unvollständig</Trans>
          )}
        </summary>
        <p>
          <Trans>
            Mehrere Rechnungen für diese Zahlung auswählen. Die Summe muss exakt
            dem Buchungsbetrag entsprechen. Belege vorher einer Kategorie und
            einem Budget zuordnen.
          </Trans>
        </p>
        {eligible.map(doc => (
          <label key={doc.id}>
            <input
              type="checkbox"
              checked={selected.includes(doc.id)}
              onChange={event =>
                setSelected(
                  event.target.checked
                    ? [...selected, doc.id]
                    : selected.filter(id => id !== doc.id),
                )
              }
            />{' '}
            {doc.name} · {euro(doc.fields.amountCents || 0)}
          </label>
        ))}
        <p>
          {selected.length ? (
            <>
              <Trans>Ausgewählt:</Trans> {euro(sum)} · <Trans>Differenz:</Trans>{' '}
              {euro(-transaction.amountCents - sum)}
            </>
          ) : (
            <Trans>
              Keine neue Auswahl. Bestehende Verknüpfungen bleiben erhalten.
            </Trans>
          )}
        </p>
        <button
          disabled={
            busy || !selected.length || sum !== -transaction.amountCents
          }
          onClick={() =>
            void run(async () => {
              await api('transaction-receipts', {
                transactionId: transaction.id,
                expected: transaction,
                items: eligible
                  .filter(doc => selected.includes(doc.id))
                  .map(doc => ({ id: doc.id, version: doc.version })),
              });
              setSelected([]);
            })
          }
        >
          <Trans>Rechnungen gemeinsam verknüpfen</Trans>
        </button>
      </details>
    </div>
  );
}
