import { useState } from 'react';
import { Trans } from 'react-i18next';

import { batchCandidates } from '../src/domain.ts';

import { t } from './i18n.ts';
import { api, euro } from './shared.ts';
import type { State } from './shared.ts';

export function BatchPayment({
  state,
  selected,
  busy,
  run,
  onLinked,
}: {
  state: State;
  selected: string[];
  busy: boolean;
  run: (work: () => Promise<unknown>) => Promise<void>;
  onLinked: () => void;
}) {
  const [chosen, setChosen] = useState('');
  const documents = state.documents.filter(doc => selected.includes(doc.id));
  const alreadyLinked = state.links.some(link =>
    selected.includes(link.document),
  );
  const unavailable = new Set([
    ...state.directExpenses
      .filter(row => row.basis.kind !== 'pending')
      .map(row => row.transactionId),
    ...state.links.map(link => link.transactionId),
    ...state.repayments.map(row => row.transactionId),
  ]);
  const matching = batchCandidates(
    documents.map(doc => doc.fields),
    state.transactions.filter(transaction => !unavailable.has(transaction.id)),
  );
  const transaction = state.transactions.find(
    row =>
      row.id === chosen &&
      matching.ranked.some(match => match.transactionId === row.id),
  );
  const ready =
    documents.length > 0 &&
    documents.length <= 100 &&
    !matching.missingCount &&
    !alreadyLinked &&
    documents.every(
      doc =>
        doc.assignment &&
        !doc.published &&
        doc.state !== 'budget-blocked' &&
        (doc.owner === state.user.id || state.user.role === 'admin'),
    );
  return (
    <div className="batch-payment">
      <h3>
        <Trans>Gemeinsame Zahlung finden</Trans>
      </h3>
      <p role="status">
        <Trans>Belegsumme:</Trans> <strong>{euro(matching.totalCents)}</strong>{' '}
        · {documents.length} <Trans>ausgewählte Belege</Trans>
      </p>
      {matching.missingCount > 0 ? (
        <p role="alert">
          {matching.missingCount}{' '}
          <Trans>
            Belege ohne gültigen Betrag. Erst Rechnungsbeträge ergänzen; die
            angezeigte Teilsumme wird noch nicht zum Matching verwendet.
          </Trans>
        </p>
      ) : matching.ranked.length ? (
        <>
          <p>
            <Trans>
              Die Buchungsbeträge passen centgenau zur Summe. Empfänger, Datum,
              Rechnungsnummer und IBAN bestimmen die Reihenfolge. Bitte Zahlung
              prüfen und ausdrücklich auswählen.
            </Trans>
          </p>
          <label>
            <Trans>Sammelzahlung auswählen</Trans>
            <select
              aria-label={t('Sammelzahlung auswählen')}
              value={transaction ? chosen : ''}
              disabled={busy || alreadyLinked}
              onChange={event => setChosen(event.target.value)}
            >
              <option value="">
                <Trans>Bitte wählen</Trans>
              </option>
              {matching.ranked.map(match => {
                const payment = state.transactions.find(
                  row => row.id === match.transactionId,
                )!;
                return (
                  <option key={payment.id} value={payment.id}>
                    {payment.date} · {payment.payee || t('Empfänger fehlt')} ·{' '}
                    {euro(payment.amountCents)} · {match.reasons.join(', ')}
                  </option>
                );
              })}
            </select>
          </label>
          {matching.ranked.length > 1 && (
            <p>
              <Trans>
                Mehrere Buchungen passen zur Summe. Es wird keine davon
                automatisch verknüpft.
              </Trans>
            </p>
          )}
          {transaction && (
            <p>
              <Trans>Ausgewählte Buchung:</Trans> {transaction.date} ·{' '}
              {transaction.payee} · {euro(transaction.amountCents)}
              <br />
              {transaction.notes}
              <br />
              <Trans>Differenz:</Trans>{' '}
              {euro(-transaction.amountCents - matching.totalCents)}
            </p>
          )}
        </>
      ) : (
        <p>
          <Trans>
            Keine freie Bankbuchung passt genau zur Belegsumme. Auswahl und
            Beträge prüfen oder weitere Umsätze importieren.
          </Trans>
        </p>
      )}
      {alreadyLinked && (
        <p role="alert">
          <Trans>
            Mindestens ein ausgewählter Beleg ist bereits verknüpft. Für eine
            neue Sammelzahlung nur unverknüpfte Belege auswählen.
          </Trans>
        </p>
      )}
      {!ready && !matching.missingCount && !alreadyLinked && (
        <p>
          <Trans>
            Vor dem Verknüpfen alle Belege einer Positivlisten-Kategorie und
            einem verfügbaren Budget zuordnen. Maximal 100 bearbeitbare Belege
            gemeinsam auswählen.
          </Trans>
        </p>
      )}
      <button
        disabled={busy || !ready || !transaction}
        onClick={() =>
          void run(async () => {
            if (!transaction) return;
            await api('transaction-receipts', {
              transactionId: transaction.id,
              expected: transaction,
              items: documents.map(doc => ({
                id: doc.id,
                version: doc.version,
              })),
            });
            onLinked();
          })
        }
      >
        <Trans>Ausgewählte Belege mit Sammelzahlung verknüpfen</Trans>
      </button>
    </div>
  );
}
