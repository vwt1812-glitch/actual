import { useState } from 'react';
import { Trans } from 'react-i18next';

import type { Document } from '../src/store.ts';

import { api, euro } from './shared.ts';
import type { State } from './shared.ts';
export function SplitLink({
  document: d,
  state,
  editable,
  busy,
  run,
}: {
  document: Document;
  state: State;
  editable: boolean;
  busy: boolean;
  run: (work: () => Promise<unknown>) => Promise<void>;
}) {
  const [parts, setParts] = useState(() =>
    d.fields.invoiceItems
      ? d.fields.invoiceItems.map(item => ({
          transactionId: '',
          amount: item.amountCents || 0,
        }))
      : [{ transactionId: '', amount: 0 }],
  );
  return (
    <details>
      <summary>
        <Trans>Teilzahlungen / Sammelerstattung aufteilen</Trans>
      </summary>
      <p>
        <Trans>
          Alle Teilbeträge in Cent; zusammen müssen sie dem Belegbetrag
          entsprechen. Mehrere Belege dürfen denselben Sammelumsatz anteilig
          nutzen.
        </Trans>
      </p>
      {parts.map((p, i) => (
        <div className="formgrid" key={i}>
          <label>
            <Trans>Teilumsatz</Trans>
            {d.fields.invoiceItems?.[i]?.invoice && (
              <small>{d.fields.invoiceItems[i].invoice}</small>
            )}
            <select
              disabled={!editable}
              value={p.transactionId}
              onChange={e =>
                setParts(
                  parts.map((old, j) =>
                    j === i ? { ...old, transactionId: e.target.value } : old,
                  ),
                )
              }
            >
              <option value="">
                <Trans>Bitte wählen</Trans>
              </option>
              {state.transactions
                .filter(t => t.amountCents < 0)
                .map(t => (
                  <option key={t.id} value={t.id}>
                    {t.date}
                    <Trans> · </Trans>
                    {t.payee}
                    <Trans> · </Trans>
                    {euro(t.amountCents)}
                  </option>
                ))}
            </select>
          </label>
          <label>
            <Trans>Teilbetrag in Cent</Trans>
            <input
              type="number"
              min="1"
              disabled={!editable}
              value={p.amount}
              onChange={e =>
                setParts(
                  parts.map((old, j) =>
                    j === i ? { ...old, amount: Number(e.target.value) } : old,
                  ),
                )
              }
            />
          </label>
        </div>
      ))}
      <button
        className="quiet"
        disabled={!editable || busy || parts.length >= 50}
        onClick={() => setParts([...parts, { transactionId: '', amount: 0 }])}
      >
        <Trans>Teilzahlung ergänzen</Trans>
      </button>
      <button
        disabled={
          !editable ||
          busy ||
          parts.some(p => !p.transactionId || p.amount <= 0)
        }
        onClick={() =>
          void run(() => api('link', { id: d.id, version: d.version, parts }))
        }
      >
        <Trans>Teilzahlungen bestätigen</Trans>
      </button>
    </details>
  );
}
