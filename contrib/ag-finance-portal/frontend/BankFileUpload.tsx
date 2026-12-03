import { useEffect, useState } from 'react';
import { Trans } from 'react-i18next';

import type { bankFileService, Resolution } from '../src/bank-file-service.ts';

import { t } from './i18n.ts';
import { api, euro } from './shared.ts';
import type { State } from './shared.ts';
type Preview = ReturnType<ReturnType<typeof bankFileService>['preview']>;
export function BankFileUpload({
  state,
  busy,
  run,
}: {
  state: State;
  busy: boolean;
  run: (work: () => Promise<unknown>) => Promise<void>;
}) {
  const [preview, setPreview] = useState<Preview | null>(null),
    [choices, setChoices] = useState<Record<string, Resolution>>({}),
    [message, setMessage] = useState('');
  const [history, setHistory] = useState<
    { id: string; filename: string; state: string; createdAt: string }[]
  >([]);
  useEffect(() => {
    void api<typeof history>('bank-files')
      .then(setHistory)
      .catch(() => undefined);
  }, []);
  async function upload(file: File) {
    setPreview(null);
    setChoices({});
    setMessage('');
    const response = await fetch('/api/bank-files/upload', {
      method: 'POST',
      headers: {
        'x-portal-request': '1',
        'x-import-name': encodeURIComponent(file.name),
      },
      body: file,
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error);
    setPreview(result);
    setChoices({});
    setMessage('');
    setHistory(await api<typeof history>('bank-files'));
  }
  async function refresh(id: string) {
    setPreview(
      await api<Preview>(`bank-files/preview?id=${encodeURIComponent(id)}`),
    );
    setChoices({});
  }
  async function commit() {
    if (!preview) return;
    const result = await api<Preview & { posting: { message: string } }>(
      'bank-files/commit',
      {
        id: preview.id,
        version: preview.version,
        signature: preview.signature,
        resolutions: Object.values(choices),
      },
    );
    const counts = result.result as { added: number; duplicates: number };
    setMessage(
      `${counts.added} neu · ${counts.duplicates} bereits vorhanden. ${result.posting.message}`,
    );
    await refresh(preview.id);
  }
  function choose(key: string, value: string) {
    setChoices(previous => ({
      ...previous,
      [key]: value.startsWith('existing:')
        ? { key, action: 'existing', transactionId: value.slice(9) }
        : { key, action: value as Resolution['action'] },
    }));
  }
  return (
    <section>
      <h2>
        <Trans>Sparkassen-Umsätze hochladen</Trans>
      </h2>
      <p>
        <Trans>
          CSV oder PDF aus dem Online-Banking. Erst prüfen, dann buchen. Bereits
          bekannte Umsätze werden bei überlappenden Zeiträumen wiedererkannt.
        </Trans>
      </p>
      <label>
        <Trans>Umsatzexport auswählen</Trans>
        <input
          aria-label={t('Umsatzexport auswählen')}
          type="file"
          accept=".csv,.pdf,text/csv,application/pdf"
          disabled={busy}
          onChange={event => {
            const file = event.target.files?.[0];
            if (file) void run(() => upload(file));
            event.target.value = '';
          }}
        />
      </label>
      {history.length > 0 && (
        <label>
          <Trans>Gespeicherten Import öffnen</Trans>
          <select
            value={preview?.id || ''}
            onChange={event => {
              const id = event.target.value;
              if (id) void run(() => refresh(id));
            }}
          >
            <option value="">
              <Trans>Import auswählen</Trans>
            </option>
            {history.map(item => (
              <option key={item.id} value={item.id}>
                {item.filename} · {item.createdAt.slice(0, 10)}
              </option>
            ))}
          </select>
        </label>
      )}
      {message && <p role="status">{message}</p>}
      {preview && (
        <>
          <h3>
            {preview.filename} · {preview.accountLabel}
          </h3>
          <p>
            <Trans>Neue Umsätze</Trans>: {preview.counts.new} ·{' '}
            <Trans>Bereits vorhanden</Trans>: {preview.counts.duplicate} ·{' '}
            <Trans>Bitte prüfen</Trans>: {preview.counts.review}
          </p>
          {preview.file.warnings.map(warning => (
            <p key={warning} className="notice">
              {warning}
            </p>
          ))}
          {!preview.actualEnabled && state.config.actualConfigured && (
            <p>
              <Trans>
                Der Upload erfasst Umsätze dauerhaft im Portal. Die Übertragung
                in das konfigurierte Actual-Konto wird nach Einrichtung separat
                aktiviert.
              </Trans>
            </p>
          )}
          <div className="bank-preview">
            {preview.decisions.map((decision, index) => (
              <article className="bank-row" key={`${decision.key}:${index}`}>
                <div>
                  <strong>
                    {decision.row.date} ·{' '}
                    {decision.row.payee || decision.row.notes}
                  </strong>
                  <p>{decision.row.notes}</p>
                  <small>{decision.reason}</small>
                </div>
                <strong className="amount">
                  {euro(decision.row.amountCents)}
                </strong>
                {preview.state !== 'committed' &&
                  decision.status !== 'duplicate' && (
                    <label>
                      <Trans>Entscheidung</Trans>
                      <select
                        aria-label={`${t('Entscheidung Umsatz')} ${index + 1}`}
                        value={
                          choices[decision.key]?.action === 'existing'
                            ? `existing:${choices[decision.key].transactionId}`
                            : choices[decision.key]?.action ||
                              (decision.status === 'new' ? 'new' : '')
                        }
                        onChange={event =>
                          choose(decision.key, event.target.value)
                        }
                      >
                        {decision.status === 'review' && (
                          <option value="">
                            <Trans>Bitte prüfen und wählen</Trans>
                          </option>
                        )}
                        <option value="new">
                          <Trans>Als eigenständige Buchung übernehmen</Trans>
                        </option>
                        {decision.candidates.map(id => {
                          const transaction = state.transactions.find(
                            transaction => transaction.id === id,
                          );
                          return (
                            <option value={`existing:${id}`} key={id}>
                              {transaction?.date} · {transaction?.payee} ·{' '}
                              {euro(transaction?.amountCents || 0)}
                            </option>
                          );
                        })}
                        <option value="skip">
                          <Trans>Diese Zeile überspringen</Trans>
                        </option>
                      </select>
                    </label>
                  )}
              </article>
            ))}
          </div>
          <button
            disabled={
              busy ||
              preview.state === 'committed' ||
              preview.decisions.some(
                decision =>
                  decision.status === 'review' && !choices[decision.key],
              )
            }
            onClick={() => void run(commit)}
          >
            <Trans>Geprüfte Umsätze buchen</Trans>
          </button>
          <button
            className="quiet"
            disabled={busy}
            onClick={() => void run(() => refresh(preview.id))}
          >
            <Trans>Vorschau aktualisieren</Trans>
          </button>
          {preview.state === 'committed' && (
            <p>
              <Trans>
                Dieser Upload ist bereits verarbeitet. Erneutes Hochladen
                erzeugt keine weiteren Buchungen.
              </Trans>
            </p>
          )}
          {preview.pending.length > 0 && state.config.actualConfigured && (
            <>
              <h3>
                <Trans>Übertragung an Actual</Trans>
              </h3>
              <p>
                <Trans>
                  Bereits übernommene Umsätze werden auch nach einer
                  Unterbrechung erkannt. Du kannst die Übertragung fortsetzen.
                </Trans>
              </p>
              <button
                className="quiet"
                disabled={busy || !preview.actualEnabled}
                onClick={() =>
                  void run(async () => {
                    const result = await api<{ message: string }>(
                      'bank-files/retry',
                      {},
                    );
                    setMessage(result.message);
                    await refresh(preview.id);
                  })
                }
              >
                <Trans>Ausstehende Übertragung erneut versuchen</Trans>
              </button>
              {preview.pending
                .filter(entry => entry.state === 'review')
                .map(entry => (
                  <article key={entry.key} className="receipt">
                    <p>
                      {entry.row.date} · {entry.row.payee} ·{' '}
                      {euro(entry.row.amountCents)}
                    </p>
                    <p>
                      <Trans>
                        In Actual ist inzwischen eine ähnliche Buchung
                        vorhanden. Bitte zuordnen oder ausdrücklich als weitere
                        Zahlung bestätigen.
                      </Trans>
                    </p>
                    {entry.candidates.map(
                      (candidate: State['transactions'][number]) => (
                        <button
                          key={candidate.id}
                          className="quiet"
                          disabled={busy}
                          onClick={() =>
                            void run(async () => {
                              await api('bank-files/resolve', {
                                key: entry.key,
                                action: 'existing',
                                transactionId: candidate.id,
                              });
                              await refresh(preview.id);
                            })
                          }
                        >
                          {candidate.date} · {candidate.payee} ·{' '}
                          <Trans>Vorhandene Buchung verwenden</Trans>
                        </button>
                      ),
                    )}
                    <button
                      disabled={busy}
                      onClick={() =>
                        void run(async () => {
                          await api('bank-files/resolve', {
                            key: entry.key,
                            action: 'new',
                          });
                          await refresh(preview.id);
                        })
                      }
                    >
                      <Trans>
                        Eigenständige zusätzliche Zahlung bestätigen
                      </Trans>
                    </button>
                  </article>
                ))}
            </>
          )}
        </>
      )}
    </section>
  );
}
