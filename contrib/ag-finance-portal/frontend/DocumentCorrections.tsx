import { useState } from 'react';
import { Trans } from 'react-i18next';

import type { Document } from '../src/store.ts';

import { t } from './i18n.ts';
import { api } from './shared.ts';
import type { State } from './shared.ts';

export function DocumentCorrections({
  documents,
  state,
  busy,
  run,
}: {
  documents: Document[];
  state: State;
  busy: boolean;
  run: (work: () => Promise<unknown>) => Promise<void>;
}) {
  const [action, setAction] = useState<'reset' | 'delete' | null>(null);
  const allowed =
    documents.length > 0 &&
    documents.length <= 100 &&
    documents.every(
      doc =>
        !doc.published &&
        (doc.owner === state.user.id || state.user.role === 'admin'),
    );
  const assigned = documents.some(
    doc => doc.assignment || state.links.some(link => link.document === doc.id),
  );
  return (
    <div className="document-corrections">
      <button
        className="quiet"
        disabled={busy || !allowed || !assigned}
        onClick={() => setAction('reset')}
      >
        <Trans>Zuordnung aufheben</Trans>
      </button>{' '}
      <button
        className="quiet"
        disabled={busy || !allowed}
        onClick={() => setAction('delete')}
      >
        <Trans>Beleg löschen</Trans>
      </button>
      {action && (
        <div role="group" aria-label={t('Korrektur bestätigen')}>
          <p>
            {documents.length} <Trans>ausgewählte Belege:</Trans>{' '}
            {action === 'delete' ? (
              <Trans>In den Papierkorb verschieben?</Trans>
            ) : (
              <Trans>
                Kategorien, Budgets und Zahlungsverknüpfungen aufheben?
              </Trans>
            )}{' '}
            <Trans>
              Reservierungen und Belegzuordnungen werden entfernt. Bankumsätze
              bleiben erhalten und erscheinen gegebenenfalls wieder ohne Beleg.
              Originaldateien bleiben erhalten.
            </Trans>
          </p>
          <button
            disabled={busy || !allowed}
            onClick={() =>
              void run(async () => {
                await api('document-corrections', {
                  action,
                  items: documents.map(doc => ({
                    id: doc.id,
                    version: doc.version,
                  })),
                });
                setAction(null);
              })
            }
          >
            {action === 'delete' ? (
              <Trans>Löschen bestätigen</Trans>
            ) : (
              <Trans>Aufheben bestätigen</Trans>
            )}
          </button>{' '}
          <button
            className="quiet"
            disabled={busy}
            onClick={() => setAction(null)}
          >
            <Trans>Abbrechen</Trans>
          </button>
        </div>
      )}
    </div>
  );
}

export function ReceiptTrash({
  state,
  busy,
  run,
}: {
  state: State;
  busy: boolean;
  run: (work: () => Promise<unknown>) => Promise<void>;
}) {
  return (
    <details className="receipt-trash">
      <summary>
        <Trans>Papierkorb</Trans> · {state.trash.length}
      </summary>
      <p>
        <Trans>
          Gelöschte Belege belasten kein Budget. Wiederherstellen erhält die
          Originaldatei; Kategorie, Budget und Bankzahlung müssen anschließend
          neu bestätigt werden.
        </Trans>
      </p>
      {state.trash.map(doc => (
        <article key={doc.id}>
          <p>
            {doc.name} · {doc.deletedAt.slice(0, 10)}
          </p>
          <button
            className="quiet"
            disabled={
              busy ||
              (doc.owner !== state.user.id && state.user.role !== 'admin')
            }
            onClick={() =>
              void run(() =>
                api('document-corrections', {
                  action: 'restore',
                  items: [{ id: doc.id, version: doc.version }],
                }),
              )
            }
          >
            <Trans>Beleg wiederherstellen</Trans>
          </button>
        </article>
      ))}
    </details>
  );
}
