/* oxlint-disable actual/no-anchor-tag -- Attachment downloads and document navigation use native links in this standalone application. */
import { useState } from 'react';
import { Trans } from 'react-i18next';

import type { Fields } from '../src/domain.ts';
import type { Document } from '../src/store.ts';

import { DocumentCorrections } from './DocumentCorrections.tsx';
import { t } from './i18n.ts';
import { InvoiceItems } from './InvoiceItems.tsx';
import { ReceiptAssignment } from './ReceiptAssignment.tsx';
import { api, euro } from './shared.ts';
import type { State } from './shared.ts';
import { SplitLink } from './SplitLink.tsx';
export function Receipt({
  document: d,
  state,
  selected,
  select,
  run,
  busy,
}: {
  document: Document;
  state: State;
  selected: boolean;
  select: () => void;
  run: (work: () => Promise<unknown>) => Promise<void>;
  busy: boolean;
}) {
  const [fields, setFields] = useState<Fields>(d.fields),
    [transactionId, setTransactionId] = useState('');
  const editable =
    (state.user.role === 'admin' || d.owner === state.user.id) && !d.published;
  const matching = state.documents.find(doc => doc.id === d.id)?.matching;
  const ownLinks = state.links.filter(l => l.document === d.id);
  const bankFee = state.financing.fees.some(
    row =>
      row.allocation &&
      ownLinks.some(link => link.transactionId === row.transaction.id),
  );
  const category = state.config.costTags.find(
    tag => tag.tag === d.assignment?.costTag,
  );
  const budgetName =
    d.assignment?.kind === 'shared'
      ? t('Gemeinsam 2:1:1:1')
      : state.config.funds.find(fund => fund.key === d.assignment?.fund)?.name;
  const status = ownLinks.length
    ? t('Mit Zahlung verknüpft')
    : d.state === 'pending'
      ? t('Wird ausgelesen')
      : d.state === 'error' || d.state === 'budget-blocked'
        ? t('Bitte prüfen')
        : !d.assignment
          ? t('Zuordnung fehlt')
          : t('Zahlung offen');
  return (
    <article className="receipt">
      {bankFee && state.config.actualConfigured && (
        <p className="notice">
          <Trans>
            Mit einer Bankgebühr verknüpft: Die Budgetauswertung belastet AG
            Allgemein. Für einen Actual-Entwurf bitte auch die Belegzuordnung
            auf AG Allgemein und Bankgebühren setzen. Förderfähigkeit bleibt
            separat zu prüfen.
          </Trans>
        </p>
      )}
      <div className="receipt-head">
        <label>
          <input
            type="checkbox"
            aria-label={`${d.name} auswählen`}
            disabled={!editable || busy || ownLinks.length > 0}
            checked={selected}
            onChange={select}
          />
          <span>
            <strong>{d.fields.payee || d.name}</strong>
            {d.fields.payee && (
              <span className="receipt-filename">{d.name}</span>
            )}
          </span>
        </label>
        <strong className="receipt-amount">
          {d.fields.amountCents ? euro(d.fields.amountCents) : '–'}
        </strong>
        <a href={`/api/documents/${d.id}/download`}>
          <Trans>Original laden</Trans>
        </a>
      </div>
      <p className="receipt-status">
        <span
          className={ownLinks.length ? 'status-pill linked' : 'status-pill'}
        >
          {status}
        </span>
        {d.fields.date && <span>{d.fields.date}</span>}
      </p>
      <InvoiceItems fields={d.fields} />
      {d.assignment && (
        <p className="receipt-budget">
          {budgetName} · {category?.label}
          {ownLinks.length > 0 && (
            <>
              <br />
              <Trans>Mit Zahlung verknüpft:</Trans>{' '}
              {euro(ownLinks.reduce((sum, link) => sum + link.amount, 0))} ·{' '}
              {ownLinks
                .map(
                  link =>
                    state.transactions.find(
                      transaction => transaction.id === link.transactionId,
                    )?.date,
                )
                .filter(Boolean)
                .join(', ')}
            </>
          )}
        </p>
      )}
      {d.error && <p role="status">{d.error}</p>}
      <details
        className="receipt-assignment-panel"
        open={!d.assignment && !ownLinks.length}
      >
        <summary>
          <Trans>Kategorie und Budget bearbeiten</Trans>
        </summary>
        <ReceiptAssignment
          document={d}
          state={state}
          editable={editable}
          busy={busy}
          run={run}
        />
      </details>
      <details>
        <summary>
          <Trans>Rechnungsdaten und Kontozuordnung</Trans>
        </summary>
        <p className="meta">
          <Trans>Hochgeladen von</Trans>{' '}
          {state.users.find(user => user.id === d.owner)?.name}
          {d.published && <Trans> · An Actual übertragen</Trans>}
        </p>
        {editable && (
          <button
            className="quiet"
            disabled={busy || ownLinks.length > 0}
            onClick={() =>
              void run(() => api('reextract', { id: d.id, version: d.version }))
            }
          >
            <Trans>Rechnung erneut automatisch auslesen</Trans>
          </button>
        )}
        {fields.invoiceItems && editable && (
          <InvoiceItems
            fields={fields}
            onChange={!busy ? setFields : undefined}
          />
        )}
        <div className="formgrid">
          <label>
            <Trans>Betrag in Cent</Trans>
            <input
              type="number"
              min="0"
              disabled={!editable || !!fields.invoiceItems}
              step="1"
              value={fields.amountCents ?? ''}
              onChange={e =>
                setFields({
                  ...fields,
                  amountCents:
                    e.target.value === '' ? undefined : Number(e.target.value),
                })
              }
            />
          </label>
          <label>
            <Trans>Enthaltenes Pfand in Cent</Trans>
            <input
              type="number"
              min="0"
              max={fields.amountCents}
              step="1"
              disabled={!editable}
              value={fields.depositCents ?? ''}
              onChange={event =>
                setFields({
                  ...fields,
                  depositCents:
                    event.target.value === ''
                      ? undefined
                      : Number(event.target.value),
                })
              }
            />
            <small>
              <Trans>
                Teil des Rechnungsbetrags. OCR-Vorschlag prüfen; Rückzahlungen
                unter Konten erfassen.
              </Trans>
            </small>
          </label>
          {(['payee', 'date', 'invoice', 'iban'] as const).map(key => (
            <label key={key}>
              {
                {
                  payee: t('Empfänger'),
                  date: t('Rechnungsdatum'),
                  invoice: t('Rechnungsnummer'),
                  iban: 'IBAN',
                }[key]
              }
              <input
                type={key === 'date' ? 'date' : 'text'}
                value={fields[key] || ''}
                disabled={!editable}
                onChange={e => setFields({ ...fields, [key]: e.target.value })}
              />
            </label>
          ))}
        </div>
        <button
          disabled={!editable || busy}
          onClick={() =>
            void run(() =>
              api('batch', {
                items: [{ id: d.id, version: d.version, fields }],
              }),
            )
          }
        >
          <Trans>Rechnungsdaten speichern</Trans>
        </button>
        {d.text && (
          <details>
            <summary>
              <Trans>Erkannten Text ansehen</Trans>
            </summary>
            <pre>{d.text}</pre>
          </details>
        )}
        <h3>
          <Trans>Mit Kontoumsatz verbinden</Trans>
        </h3>
        <p>
          {matching?.automatic
            ? 'Eindeutiger Vorschlag – bitte bestätigen.'
            : matching?.ranked.length
              ? 'Mögliche Treffer – bitte prüfen.'
              : 'Kein sicherer Treffer. Private Auslage kann bis zur Erstattung offen bleiben.'}
        </p>
        {matching?.ranked.slice(0, 5).map(m => (
          <button
            className="quiet"
            disabled={!editable || busy || ownLinks.length > 0}
            key={m.transactionId}
            onClick={() => setTransactionId(m.transactionId)}
          >
            {state.transactions.find(t => t.id === m.transactionId)?.date} ·{' '}
            {euro(
              state.transactions.find(t => t.id === m.transactionId)
                ?.amountCents || 0,
            )}{' '}
            ·{state.transactions.find(t => t.id === m.transactionId)?.payee}
            <Trans> ·</Trans> {m.score}
            <Trans> Punkte · </Trans>
            {m.reasons.join(', ')}
          </button>
        ))}
        {ownLinks.map(l => (
          <p key={l.transactionId}>
            <Trans>Verknüpft:</Trans>{' '}
            {state.transactions.find(t => t.id === l.transactionId)?.payee}
            <Trans> ·</Trans> {euro(l.amount)}
          </p>
        ))}
        <label>
          <Trans>Umsatz auswählen</Trans>
          <select
            value={transactionId}
            disabled={!editable || ownLinks.length > 0}
            onChange={e => setTransactionId(e.target.value)}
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
        <button
          disabled={
            !editable ||
            busy ||
            ownLinks.length > 0 ||
            !transactionId ||
            !d.fields.amountCents
          }
          onClick={() =>
            void run(() =>
              api('link', {
                id: d.id,
                version: d.version,
                parts: [{ transactionId, amount: d.fields.amountCents }],
              }),
            )
          }
        >
          <Trans>Verknüpfung bestätigen</Trans>
        </button>
        <SplitLink
          document={d}
          state={state}
          editable={editable && ownLinks.length === 0}
          busy={busy}
          run={run}
        />
        {state.user.role === 'admin' && state.config.actualConfigured && (
          <button
            className="quiet"
            disabled={
              busy ||
              !d.assignment ||
              !ownLinks.length ||
              d.published === 'complete'
            }
            onClick={() =>
              void run(() => api('publish', { id: d.id, version: d.version }))
            }
          >
            <Trans>Beleg an Actual übertragen</Trans>
          </button>
        )}
      </details>
      {editable && (
        <details className="receipt-corrections">
          <summary>
            <Trans>Korrigieren oder löschen</Trans>
          </summary>
          {ownLinks.length > 0 && (
            <p>
              <Trans>
                Bereits mit einer Zahlung verknüpft. Für eine neue Verknüpfung
                zuerst die bisherige Zuordnung aufheben.
              </Trans>
            </p>
          )}
          <DocumentCorrections
            documents={[d]}
            state={state}
            busy={busy}
            run={run}
          />
        </details>
      )}
    </article>
  );
}
