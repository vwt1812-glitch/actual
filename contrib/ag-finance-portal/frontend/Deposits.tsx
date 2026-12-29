import { useState } from 'react';
import { Trans } from 'react-i18next';

import { t } from './i18n.ts';
import { api, euro } from './shared.ts';
import type { State } from './shared.ts';

export function Deposits({
  state,
  busy,
  run,
}: {
  state: State;
  busy: boolean;
  run: (work: () => Promise<unknown>) => Promise<void>;
}) {
  const [selected, setSelected] = useState<Record<string, number>>({});
  const [payment, setPayment] = useState('');
  const [all, setAll] = useState(state.user.role === 'admin');
  const [remove, setRemove] = useState('');
  const claims = state.depositClaims.filter(
    c => all || c.owner === state.user.id,
  );
  const editable = claims.filter(
    c =>
      (c.owner === state.user.id || state.user.role === 'admin') &&
      c.ready &&
      c.outstandingCents > 0,
  );
  const items = editable
    .filter(c => selected[c.documentId] > 0)
    .map(c => ({
      documentId: c.documentId,
      version: c.version,
      amountCents: selected[c.documentId],
    }));
  const total = items.reduce((sum, i) => sum + i.amountCents, 0);
  const knownGrants = new Set(
    state.financing.periods.flatMap(p => p.transactionIds),
  );
  const available = state.transactions.filter(
    tx =>
      tx.amountCents > 0 &&
      !knownGrants.has(tx.id) &&
      !state.depositRefunds.some(r => r.transactionId === tx.id) &&
      !state.overpaymentRefunds.some(r => r.transactionId === tx.id),
  );
  const transaction = available.find(tx => tx.id === payment);
  return (
    <section>
      <h2>
        <Trans>Pfand und Rückzahlungen</Trans>
      </h2>
      <p>
        <Trans>
          Im Beleg enthaltenes Pfand bleibt Teil der ursprünglichen Ausgabe.
          Erst ein importierter Zahlungseingang auf dem AG-Konto wird als
          Rückzahlung verbucht. Mehrere Belege können gemeinsam zurückgezahlt
          werden. Eine Rückzahlung für ein Vorjahr gehört zu dessen Budget und
          erhöht nicht das neue Jahresbudget.
        </Trans>
      </p>
      <label className="check">
        <input
          type="checkbox"
          checked={all}
          onChange={event => setAll(event.target.checked)}
        />
        <Trans>Alle Pfandbelege anzeigen</Trans>
      </label>
      {!claims.length && (
        <p>
          <Trans>
            Noch kein Pfand erfasst. Den enthaltenen Pfandbetrag bei den
            Rechnungsdaten prüfen und speichern.
          </Trans>
        </p>
      )}
      <ul className="account-entries">
        {claims.map(c => (
          <li key={c.documentId}>
            <strong>{c.name}</strong> · {c.date} · {c.payee} ·{' '}
            {euro(c.invoiceAmountCents)}
            <p>
              <Trans>Enthaltenes Pfand:</Trans> {euro(c.depositCents)} ·{' '}
              <Trans>Zurückgezahlt:</Trans> {euro(c.refundedCents)} ·{' '}
              <Trans>Offen:</Trans> {euro(c.outstandingCents)}
            </p>
            {!c.ready && (
              <p>
                <Trans>
                  Rechnung zuerst vollständig einer gebuchten Auszahlung
                  zuordnen.
                </Trans>
              </p>
            )}
            {editable.includes(c) && (
              <label>
                <Trans>Jetzt zuzuordnende Rückzahlung in Cent</Trans>
                <input
                  aria-label={t('Pfandrückzahlung in Cent') + ' ' + c.name}
                  type="number"
                  min="0"
                  max={c.outstandingCents}
                  step="1"
                  value={selected[c.documentId] ?? ''}
                  disabled={busy}
                  onChange={event =>
                    setSelected({
                      ...selected,
                      [c.documentId]: Number(event.target.value),
                    })
                  }
                />
              </label>
            )}
          </li>
        ))}
      </ul>
      {!!editable.length && (
        <>
          <label>
            <Trans>Eingegangene Pfandrückzahlung</Trans>
            <select
              aria-label={t('Eingegangene Pfandrückzahlung')}
              value={payment}
              onChange={event => setPayment(event.target.value)}
            >
              <option value="">
                <Trans>Bitte wählen</Trans>
              </option>
              {available.map(tx => (
                <option key={tx.id} value={tx.id}>
                  {tx.date} · {tx.payee} · {euro(tx.amountCents)}
                </option>
              ))}
            </select>
          </label>
          <p>
            <Trans>Ausgewählt:</Trans> {euro(total)} ·{' '}
            <Trans>Zahlungseingang:</Trans>{' '}
            {transaction ? euro(transaction.amountCents) : '–'}
          </p>
          <button
            disabled={
              busy ||
              !transaction ||
              total <= 0 ||
              total !== transaction.amountCents ||
              items.some(
                i =>
                  i.amountCents >
                  (editable.find(c => c.documentId === i.documentId)
                    ?.outstandingCents || 0),
              )
            }
            onClick={() =>
              void run(async () => {
                await api('deposit-refunds', {
                  transactionId: transaction!.id,
                  expected: transaction,
                  items,
                });
                setSelected({});
                setPayment('');
              })
            }
          >
            <Trans>Pfandrückzahlung verbuchen</Trans>
          </button>
        </>
      )}
      {!!state.depositRefunds.length && (
        <details>
          <summary>
            <Trans>Verbuchte Pfandrückzahlungen</Trans>
          </summary>
          {state.depositRefunds.map(r => (
            <article key={r.id}>
              <p>
                {r.date} · {r.payee} · {euro(r.amountCents)}
              </p>
              <ul>
                {r.parts.map(p => (
                  <li key={p.documentId}>
                    {state.documents.find(d => d.id === p.documentId)?.name} ·{' '}
                    {euro(p.amountCents)} ·{' '}
                    {p.portions
                      .map(
                        v =>
                          `${v.year}: ${state.config.funds.find(f => f.key === v.fund)?.name} ${euro(v.amountCents)}`,
                      )
                      .join('; ')}
                  </li>
                ))}
              </ul>
              {(r.owner === state.user.id || state.user.role === 'admin') && (
                <>
                  <label>
                    <input
                      type="checkbox"
                      checked={remove === r.id}
                      onChange={event =>
                        setRemove(event.target.checked ? r.id : '')
                      }
                    />
                    <Trans>
                      Diese Pfandzuordnung aufheben; Bankumsatz bleibt erhalten
                    </Trans>
                  </label>
                  <button
                    disabled={busy || remove !== r.id}
                    onClick={() =>
                      void run(async () => {
                        const tx = state.transactions.find(
                          t => t.id === r.transactionId,
                        );
                        await api('deposit-refunds/remove', {
                          id: r.id,
                          version: r.version,
                          transactionId: r.transactionId,
                          expected: tx,
                        });
                        setRemove('');
                      })
                    }
                  >
                    <Trans>Pfandzuordnung aufheben</Trans>
                  </button>
                </>
              )}
            </article>
          ))}
        </details>
      )}
    </section>
  );
}
