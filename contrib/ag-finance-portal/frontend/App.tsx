import type { FormEvent } from 'react';
import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
/* oxlint-disable actual/no-anchor-tag -- Standalone portal uses document and attachment URLs without Actual's router. */
import { Trans } from 'react-i18next';

import type { Assignment } from '../src/domain.ts';

import { Admin } from './Admin.tsx';
import { BankAccount } from './BankAccount.tsx';
import { BatchPayment } from './BatchPayment.tsx';
import { CostNote, CostOptions } from './CostOptions.tsx';
import { DocumentCorrections, ReceiptTrash } from './DocumentCorrections.tsx';
import { Financing } from './Financing.tsx';
import { t } from './i18n.ts';
import { Receipt } from './Receipt.tsx';
import { api, euro } from './shared.ts';
import type { State } from './shared.ts';
import { TransactionReceipts } from './TransactionReceipts.tsx';
import { VirtualAccounts } from './VirtualAccounts.tsx';
import { YearReport } from './YearReport.tsx';

export function App() {
  const [state, setState] = useState<State | null>(null),
    [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [busy, setBusy] = useState(false);
  const [page, setPage] = useState('inbox'),
    [all, setAll] = useState(false),
    [selected, setSelected] = useState<string[]>([]);
  const [fund, setFund] = useState(''),
    [responsible, setResponsible] = useState(''),
    [tag, setTag] = useState(''),
    [kind, setKind] = useState<Assignment['kind']>('group');
  const [budgetYear, setBudgetYear] = useState(() => new Date().getFullYear());
  const [uploadFiles, setUploadFiles] = useState<File[]>([]);
  const [fileInputKey, setFileInputKey] = useState(0);
  async function refresh() {
    const next = await api<State>('state');
    setState(next);
    setSelected(current =>
      current.filter(
        id =>
          next.documents.some(doc => doc.id === id) &&
          !next.links.some(link => link.document === id),
      ),
    );
    setFund(f => f || next.user.defaultFund);
    setResponsible(r => r || next.user.id);
  }
  useEffect(() => {
    void refresh().catch(() => undefined);
  }, []);
  useEffect(() => {
    if (!state?.documents.some(doc => doc.state === 'pending')) return;
    const timer = setInterval(() => {
      if (!busy) void refresh().catch(() => undefined);
    }, 3000);
    return () => clearInterval(timer);
  }, [state?.documents, busy]);
  async function run(work: () => Promise<unknown>, reload = true) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await work();
      if (reload) await refresh();
    } catch (e) {
      if (e instanceof Error && 'status' in e && e.status === 401) {
        setState(null);
        setPage('inbox');
        setSelected([]);
        setFund('');
        setResponsible('');
        setTag('');
        setKind('group');
        setAll(false);
        setUploadFiles([]);
      }
      setError(e instanceof Error ? e.message : 'Fehler');
    } finally {
      setBusy(false);
    }
  }
  async function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    await run(() =>
      api('login', { name: form.get('name'), password: form.get('password') }),
    );
  }
  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!uploadFiles.length || !tag || busy) return;
    await run(async () => {
      let duplicates = 0,
        uploaded = 0;
      const failures: string[] = [];
      const failedFiles: File[] = [];
      for (const file of uploadFiles) {
        try {
          const response = await fetch('/api/upload', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/octet-stream',
              'x-receipt-name': encodeURIComponent(file.name),
              'x-receipt-assignment': JSON.stringify({
                responsible: state?.user.id,
                fund: kind === 'general' ? state?.config.funds[4].key : fund,
                costTag: tag,
                kind,
                budgetYear,
              }),
              'x-portal-request': '1',
            },
            body: file,
          });
          const result = await response.json();
          if (!response.ok) throw new Error(result.error);
          if (result.duplicate) duplicates++;
          else uploaded++;
        } catch (e) {
          failedFiles.push(file);
          failures.push(
            `${file.name}: ${e instanceof Error ? e.message : 'Upload fehlgeschlagen'}`,
          );
        }
      }
      setNotice(
        `${uploaded} Belege gespeichert · ${duplicates} Duplikate erkannt`,
      );
      setError(failures.join('; '));
      setUploadFiles(failedFiles);
      if (!failedFiles.length) setFileInputKey(key => key + 1);
    });
  }
  if (!state) {
    return (
      <main className="login">
        <h1>
          <Trans>Bunte AG · Finanzen</Trans>
        </h1>
        <p>
          <Trans>Belege sammeln. Gemeinsam den Überblick behalten.</Trans>
        </p>
        <form onSubmit={login}>
          <label>
            <Trans>Benutzername</Trans>
            <input name="name" autoComplete="username" required />
          </label>
          <label>
            <Trans>Passwort</Trans>
            <input
              name="password"
              type="password"
              autoComplete="current-password"
              required
            />
          </label>
          <button disabled={busy}>
            <Trans>Anmelden</Trans>
          </button>
        </form>
        {error && <p role="alert">{error}</p>}
      </main>
    );
  }
  const visible = state.documents.filter(d => all || d.owner === state.user.id);
  async function assign() {
    await run(async () => {
      await api('batch', {
        items: state?.documents
          .filter(d => selected.includes(d.id))
          .map(d => ({
            id: d.id,
            version: d.version,
            assignment: {
              responsible,
              fund,
              costTag: tag,
              kind,
              eligible: false,
              budgetYear,
            },
          })),
      });
      setNotice('Zuordnungen gespeichert.');
    });
  }
  return (
    <>
      <header>
        <a href="/" className="brand">
          <Trans>Bunte AG </Trans>
          <span>
            <Trans>Finanzen</Trans>
          </span>
        </a>
        <div>
          {state.user.name}{' '}
          <button
            className="quiet"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                await api('logout', {});
                setState(null);
                setPage('inbox');
                setSelected([]);
                setFund('');
                setResponsible('');
                setTag('');
                setKind('group');
                setAll(false);
                setUploadFiles([]);
              }, false)
            }
          >
            <Trans>Abmelden</Trans>
          </button>
        </div>
      </header>
      <nav aria-label={t('Bereiche')}>
        {[
          ['inbox', 'Belegeingang'],
          ['transactions', 'Kontoumsätze'],
          ['accounts', 'Konten'],
          ['reports', 'Jahresprüfung'],
          ...(state.user.role === 'admin' ? [['admin', 'Verwaltung']] : []),
        ].map(([key, label]) => (
          <button
            key={key}
            aria-current={page === key ? 'page' : undefined}
            onClick={() => setPage(key)}
          >
            {label}
          </button>
        ))}
      </nav>
      <main>
        {state.config.testMode && (
          <p className="notice" role="status">
            <Trans>
              Getrennte Testinstanz · Uploads und Zuordnungen bleiben in dieser
              Testdatenbank. Keine Verbindung zu Actual oder zur Bank.
            </Trans>
          </p>
        )}
        <div className="title">
          <div>
            <h1>
              {page === 'inbox'
                ? t('Belegeingang')
                : page === 'transactions'
                  ? t('Kontoumsätze')
                  : page === 'accounts'
                    ? t('Konten')
                    : page === 'reports'
                      ? t('Jahresprüfung')
                      : t('Verwaltung')}
            </h1>
            <p>
              {page === 'inbox'
                ? 'Jetzt hochladen, später in Ruhe zuordnen.'
                : 'Gemeinsame Einsicht für alle fünf Mitglieder.'}
            </p>
          </div>
          <button
            className="quiet"
            disabled={busy}
            onClick={() => void run(refresh)}
          >
            <Trans>Aktualisieren</Trans>
          </button>
        </div>
        <div className="bank" role="status">
          <Trans>Bankimport:</Trans>{' '}
          {state.bank?.state === 'ok'
            ? `${t('Letzter Erfolg')} ${new Date(state.bank.lastSuccess).toLocaleString('de-DE')}`
            : state.bank?.message || t('Noch nicht eingerichtet')}
          {state.bank?.reauthorizationRequired &&
            ' · Autorisierung in Actual erneuern'}
        </div>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        {notice && (
          <p className="notice" role="status">
            {notice}
          </p>
        )}
        {page === 'accounts' && (
          <>
            <BankAccount state={state} busy={busy} run={run} />
            <VirtualAccounts state={state} />
            <Financing
              state={state}
              busy={busy}
              run={state.user.role === 'admin' ? run : undefined}
            />
          </>
        )}
        {page === 'inbox' && (
          <>
            <section className="upload">
              <h2>
                <Trans>Rechnungen sammeln</Trans>
              </h2>
              <p id="receipt-upload-help">
                <Trans>
                  Dateien auswählen, Kostenart und Budget festlegen, dann
                  „Belege hochladen" drücken. Die Auswahl allein lädt noch
                  nichts hoch.
                </Trans>
              </p>
              <form onSubmit={upload}>
                <CostNote categories={state.config.costTags} current={tag} />
                <label className="file">
                  <Trans>Belege auswählen</Trans>
                  <input
                    key={fileInputKey}
                    aria-label={t('Belege auswählen')}
                    aria-describedby="receipt-upload-help"
                    type="file"
                    disabled={busy}
                    multiple
                    accept="application/pdf,image/jpeg,image/png"
                    onChange={event =>
                      setUploadFiles(Array.from(event.target.files || []))
                    }
                  />
                </label>
                {uploadFiles.length > 0 && (
                  <p role="status">
                    {uploadFiles.length} <Trans>Dateien ausgewählt:</Trans>{' '}
                    {uploadFiles.map(file => file.name).join(', ')}
                  </p>
                )}
                <div className="formgrid">
                  <label>
                    <Trans>Upload-Kategorie der Positivliste</Trans>
                    <select
                      aria-label={t('Upload-Kategorie der Positivliste')}
                      required
                      disabled={busy}
                      value={tag}
                      onChange={event => setTag(event.target.value)}
                    >
                      <option value="">
                        <Trans>Bitte wählen</Trans>
                      </option>
                      <CostOptions
                        categories={state.config.costTags}
                        current={tag}
                      />
                    </select>
                  </label>
                  <label>
                    <Trans>Upload-Kostenträger</Trans>
                    <select
                      aria-label={t('Upload-Kostenträger')}
                      disabled={busy}
                      value={kind}
                      onChange={event =>
                        setKind(event.target.value as Assignment['kind'])
                      }
                    >
                      <option value="group">
                        <Trans>Eigene Gruppierung</Trans>
                      </option>
                      <option value="personal">
                        <Trans>
                          Private Auslage für die eigene Gruppierung
                        </Trans>
                      </option>
                      <option
                        value="general"
                        disabled={state.budgets.accounts[4].availableCents <= 0}
                      >
                        <Trans>AG Allgemein</Trans>
                      </option>
                      <option value="shared">
                        <Trans>
                          Gemeinsam: 2/5 Politbande, je 1/5 übrige Gruppierungen
                        </Trans>
                      </option>
                    </select>
                  </label>
                  <label>
                    <Trans>Upload-Budgetjahr</Trans>
                    <input
                      aria-label={t('Upload-Budgetjahr')}
                      required
                      disabled={busy}
                      type="number"
                      min="2020"
                      max="2099"
                      value={budgetYear}
                      onChange={event =>
                        setBudgetYear(Number(event.target.value))
                      }
                    />
                  </label>
                  {state.user.role === 'admin' && (
                    <label>
                      <Trans>Gruppierung für den Upload</Trans>
                      <select
                        aria-label={t('Gruppierung für den Upload')}
                        disabled={busy}
                        value={fund}
                        onChange={event => setFund(event.target.value)}
                      >
                        {state.config.funds.map(account => (
                          <option key={account.key} value={account.key}>
                            {account.name}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                </div>
                {state.budgets.accounts[4].availableCents <= 0 && (
                  <p>
                    <Trans>
                      AG Allgemein ist ohne verfügbares Guthaben gesperrt. Bitte
                      Gruppierung oder gemeinsame Aufteilung wählen.
                    </Trans>
                  </p>
                )}
                <p>
                  <Trans>
                    PDF, JPEG oder PNG · bis 10 MB je Datei · lokale
                    Texterkennung
                  </Trans>
                </p>
                {!tag && (
                  <p>
                    <Trans>
                      Bitte vor dem Hochladen eine Positivlisten-Kategorie
                      wählen.
                    </Trans>
                  </p>
                )}
                <button
                  type="submit"
                  disabled={
                    busy ||
                    !uploadFiles.length ||
                    (kind === 'general' &&
                      state.budgets.accounts[4].availableCents <= 0)
                  }
                >
                  {busy
                    ? t('Belege werden hochgeladen …')
                    : t('Belege hochladen')}
                </button>
              </form>
            </section>
            <div className="toolbar">
              <h2>
                {all ? t('Alle Belege') : t('Meine Belege')}{' '}
                <span className="count">{visible.length}</span>
              </h2>
              <label>
                <input
                  type="checkbox"
                  checked={all}
                  onChange={e => setAll(e.target.checked)}
                />{' '}
                <Trans>Alle anzeigen</Trans>
              </label>
            </div>
            {selected.length > 0 && (
              <section className="batch">
                <h2>
                  {selected.length}
                  <Trans> Belege gemeinsam zuordnen</Trans>
                </h2>
                <CostNote categories={state.config.costTags} current={tag} />
                <div className="formgrid">
                  <label>
                    <Trans>Ausgabeverantwortung</Trans>
                    <select
                      value={responsible}
                      onChange={e => setResponsible(e.target.value)}
                    >
                      {state.users.map(u => (
                        <option key={u.id} value={u.id}>
                          {u.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    <Trans>Art</Trans>
                    <select
                      value={kind}
                      onChange={e =>
                        setKind(e.target.value as Assignment['kind'])
                      }
                    >
                      <option value="group">
                        <Trans>Gruppierung</Trans>
                      </option>
                      <option value="personal">
                        <Trans>Persönliche Ausgabe / Auslage</Trans>
                      </option>
                      <option
                        value="general"
                        disabled={state.budgets.accounts[4].availableCents <= 0}
                      >
                        <Trans>AG Allgemein</Trans>
                      </option>
                      <option value="shared">
                        <Trans>Gemeinschaft 2:1:1:1</Trans>
                      </option>
                    </select>
                  </label>
                  <label>
                    <Trans>Kostenträger</Trans>
                    <select
                      value={fund}
                      onChange={e => setFund(e.target.value)}
                    >
                      {state.config.funds.map(f => (
                        <option key={f.key} value={f.key}>
                          {f.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    <Trans>Positivlisten-Kategorie</Trans>
                    <select value={tag} onChange={e => setTag(e.target.value)}>
                      <option value="">
                        <Trans>Bitte wählen</Trans>
                      </option>
                      <CostOptions
                        categories={state.config.costTags}
                        current={tag}
                      />
                    </select>
                  </label>
                </div>
                <button disabled={busy || !tag} onClick={() => void assign()}>
                  <Trans>Zuordnung speichern</Trans>
                </button>
                <BatchPayment
                  key={selected.join(',')}
                  state={state}
                  selected={selected}
                  busy={busy}
                  run={run}
                  onLinked={() => {
                    setSelected([]);
                    setNotice(
                      'Ausgewählte Belege mit Sammelzahlung verknüpft.',
                    );
                  }}
                />
                <DocumentCorrections
                  documents={state.documents.filter(doc =>
                    selected.includes(doc.id),
                  )}
                  state={state}
                  busy={busy}
                  run={run}
                />
              </section>
            )}
            {!visible.length && (
              <p className="empty">
                <Trans>
                  Noch keine Belege vorhanden. Hochgeladene Rechnungen bleiben
                  hier bis zur Bearbeitung gespeichert.
                </Trans>
              </p>
            )}
            {visible.map(doc => (
              <Receipt
                key={`${doc.id}-${doc.version}`}
                document={doc}
                state={state}
                selected={selected.includes(doc.id)}
                select={() =>
                  setSelected(old =>
                    old.includes(doc.id)
                      ? old.filter(id => id !== doc.id)
                      : [...old, doc.id],
                  )
                }
                run={run}
                busy={busy}
              />
            ))}
            <ReceiptTrash state={state} busy={busy} run={run} />
          </>
        )}
        {page === 'transactions' && (
          <>
            <h2>
              {state.missing.length}
              <Trans> Umsätze ohne Beleg</Trans>
            </h2>
            <div className="ledger">
              {state.transactions.length ? (
                state.transactions.map(transaction => (
                  <article key={transaction.id}>
                    <div>
                      <strong>
                        {transaction.payee || t('Unbekannter Empfänger')}
                      </strong>
                      <p>
                        {transaction.date}
                        <Trans> · </Trans>
                        {transaction.notes}
                      </p>
                      <small>
                        {transaction.amountCents >= 0
                          ? t('Einnahme')
                          : state.missing.includes(transaction.id)
                            ? t('Beleg fehlt')
                            : t('Beleg verknüpft')}
                      </small>
                    </div>
                    <strong className="amount">
                      {euro(transaction.amountCents)}
                    </strong>
                    {transaction.amountCents < 0 && (
                      <TransactionReceipts
                        state={state}
                        transaction={transaction}
                        run={run}
                        busy={busy}
                      />
                    )}
                  </article>
                ))
              ) : (
                <p>
                  <Trans>Noch keine Umsätze importiert.</Trans>
                </p>
              )}
            </div>
          </>
        )}
        {page === 'reports' && (
          <>
            <Financing state={state} />
            <section>
              <h2>
                <Trans>Monatliche Mittel</Trans>
              </h2>
              <dl className="funds">
                {state.config.funds.map(f => (
                  <div key={f.key}>
                    <dt>{f.name}</dt>
                    <dd>{euro(f.monthlyCents)}</dd>
                  </div>
                ))}
              </dl>
            </section>
            <section>
              <h2>
                <Trans>Abschluss vorbereiten</Trans>
              </h2>
              <p>
                {state.missing.length}
                <Trans> Umsätze ohne Beleg ·</Trans>{' '}
                {state.documents.filter(d => !d.assignment).length}
                <Trans> Belege ohne Zuordnung</Trans>
              </p>
              <p>
                <Trans>
                  Die Prüfliste enthält auch nicht förderfähige Umsätze und
                  offene Auslagen. Die bisherigen Mittelverwendungsnachweise
                  bleiben im Berichtsdienst verfügbar.
                </Trans>
              </p>
              <YearReport />
            </section>
          </>
        )}
        {page === 'admin' && state.user.role === 'admin' && (
          <Admin state={state} busy={busy} run={run} />
        )}
      </main>
      <footer>
        <Trans>
          Bunte AG · Belege und Buchungen sind für alle Mitglieder lesbar.
        </Trans>
      </footer>
    </>
  );
}

const root = document.getElementById('root');
if (root) createRoot(root).render(<App />);
