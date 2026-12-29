import type { FormEvent } from 'react';
import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
/* oxlint-disable actual/no-anchor-tag -- Standalone portal uses document and attachment URLs without Actual's router. */
import { Trans } from 'react-i18next';

import { normalize } from '../src/domain.ts';
import type { Assignment } from '../src/domain.ts';
import { sortTransactionsNewestFirst } from '../src/transaction-order.ts';

import { Admin } from './Admin.tsx';
import { BankAccount } from './BankAccount.tsx';
import { BatchPayment } from './BatchPayment.tsx';
import { CalendarPortal } from './CalendarPortal.tsx';
import { CalendarUsers } from './CalendarUsers.tsx';
import { CostNote, CostOptions } from './CostOptions.tsx';
import { Deposits } from './Deposits.tsx';
import { DirectExpense } from './DirectExpense.tsx';
import { DocumentCorrections, ReceiptTrash } from './DocumentCorrections.tsx';
import { Financing } from './Financing.tsx';
import { t } from './i18n.ts';
import { retireLegacyWorkers } from './legacy-worker.ts';
import { OfficeCalendar } from './OfficeCalendar.tsx';
import { OverpaymentRefunds } from './OverpaymentRefunds.tsx';
import { PasswordRecovery, PasswordSettings } from './PasswordSettings.tsx';
import { PendingExpense } from './PendingExpense.tsx';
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
  const [receiptQuery, setReceiptQuery] = useState('');
  const [receiptFilter, setReceiptFilter] = useState('all');
  const [transactionQuery, setTransactionQuery] = useState('');
  const [transactionFilter, setTransactionFilter] = useState('all');
  const [accountOpen, setAccountOpen] = useState(false);
  const [recovery, setRecovery] = useState(() => {
    const token = new URLSearchParams(window.location.hash.slice(1)).get(
      'reset',
    );
    if (token) window.history.replaceState(null, '', '/');
    return token || '';
  });
  const [forgot, setForgot] = useState(false);
  const [showLoginPassword, setShowLoginPassword] = useState(false);
  async function refresh() {
    const next = await api<State>('state');
    setState(next);
    setSelected(current =>
      current.filter(
        id =>
          next.documents?.some(doc => doc.id === id) &&
          !next.links?.some(link => link.document === id),
      ),
    );
    setFund(f => f || next.user.defaultFund);
    setResponsible(r => r || next.user.id);
  }
  useEffect(() => {
    void refresh().catch(() => undefined);
  }, []);
  useEffect(() => {
    if (!state?.documents?.some(doc => doc.state === 'pending')) return;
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
        setAccountOpen(false);
        setReceiptQuery('');
        setReceiptFilter('all');
        setTransactionQuery('');
        setTransactionFilter('all');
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
    setShowLoginPassword(false);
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
  function passwordChanged() {
    setState(null);
    setPage('inbox');
    setAccountOpen(false);
    setSelected([]);
    setFund('');
    setResponsible('');
    setTag('');
    setReceiptQuery('');
    setReceiptFilter('all');
    setTransactionQuery('');
    setTransactionFilter('all');
    setUploadFiles([]);
    setNotice('Passwort geändert. Bitte erneut anmelden.');
  }
  if (recovery || forgot) {
    return (
      <PasswordRecovery
        token={recovery}
        onBack={() => {
          setRecovery('');
          setForgot(false);
          setState(null);
          setFund('');
          setResponsible('');
          setTag('');
          setSelected([]);
          setUploadFiles([]);
          setReceiptQuery('');
          setReceiptFilter('all');
          setTransactionQuery('');
          setTransactionFilter('all');
          setAccountOpen(false);
        }}
      />
    );
  }
  if (!state) {
    return (
      <main className="login">
        <h1>
          <Trans>Bunte AG · Portal</Trans>
        </h1>
        <p>
          <Trans>Mit deinem persönlichen Zugang anmelden.</Trans>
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
              id="login-password"
              type={showLoginPassword ? 'text' : 'password'}
              autoComplete="current-password"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              required
            />
          </label>
          <label className="password-visibility">
            <input
              type="checkbox"
              checked={showLoginPassword}
              onChange={event => setShowLoginPassword(event.target.checked)}
              aria-controls="login-password"
            />
            <Trans>Passwort anzeigen</Trans>
          </label>
          <button disabled={busy}>
            <Trans>Anmelden</Trans>
          </button>
        </form>
        <button
          className="quiet"
          onClick={() => {
            setShowLoginPassword(false);
            setForgot(true);
          }}
        >
          <Trans>Passwort vergessen?</Trans>
        </button>
        {notice && (
          <p className="notice" role="status">
            {notice}
          </p>
        )}
        {error && <p role="alert">{error}</p>}
      </main>
    );
  }
  if (state.user.mustChangePassword) {
    return (
      <main className="login">
        <h1>
          <Trans>Persönliches Passwort festlegen</Trans>
        </h1>
        <p>
          <Trans>
            Bitte ersetze dein Startpasswort, bevor du das Portal nutzt.
          </Trans>
        </p>
        <PasswordSettings onChanged={passwordChanged} />
        <button
          className="quiet"
          onClick={() =>
            void run(async () => {
              await api('logout', {});
              passwordChanged();
            }, false)
          }
        >
          <Trans>Abmelden</Trans>
        </button>
      </main>
    );
  }
  if (state.user.role === 'calendar') {
    return (
      <CalendarPortal
        user={state.user}
        onSessionEnded={message => {
          passwordChanged();
          setNotice(message || '');
        }}
      />
    );
  }
  const visible = state.documents.filter(d => {
    const linked = state.links.some(link => link.document === d.id);
    return (
      (all || d.owner === state.user.id) &&
      (receiptFilter === 'all' ||
        (receiptFilter === 'linked' ? linked : !linked)) &&
      normalize(
        `${d.name} ${d.fields.payee || ''} ${d.fields.invoice || ''} ${d.fields.amountCents ? euro(d.fields.amountCents) : ''}`,
      ).includes(normalize(receiptQuery))
    );
  });
  const visibleTransactions = sortTransactionsNewestFirst(
    state.transactions,
  ).filter(transaction => {
    const receipts = state.links
      .filter(link => link.transactionId === transaction.id)
      .map(
        link =>
          state.documents.find(doc => doc.id === link.document)?.name || '',
      )
      .join(' ');
    return (
      (transactionFilter === 'all' ||
        (transactionFilter === 'missing'
          ? state.missing.includes(transaction.id)
          : transactionFilter === 'expenses'
            ? transaction.amountCents < 0
            : transaction.amountCents > 0)) &&
      normalize(
        `${transaction.date} ${transaction.payee || ''} ${transaction.notes || ''} ${euro(transaction.amountCents)} ${receipts}`,
      ).includes(normalize(transactionQuery))
    );
  });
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
          <button
            className="account-name"
            aria-label={t('Passwort und Konto')}
            onClick={() => setAccountOpen(value => !value)}
          >
            {state.user.name}
          </button>{' '}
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
                setAccountOpen(false);
                setReceiptQuery('');
                setReceiptFilter('all');
                setTransactionQuery('');
                setTransactionFilter('all');
                setUploadFiles([]);
              }, false)
            }
          >
            <Trans>Abmelden</Trans>
          </button>
        </div>
      </header>
      <nav
        className={
          state.user.role === 'admin' ? 'app-nav admin-nav' : 'app-nav'
        }
        aria-label={t('Bereiche')}
      >
        {[
          ['inbox', 'Belegeingang', 'Belege'],
          ['transactions', 'Kontoumsätze', 'Umsätze'],
          ['accounts', 'Konten', 'Konten'],
          ['office', 'Bürokalender', 'Büro'],
          ['reports', 'Jahresprüfung', 'Prüfung'],
          ...(state.user.role === 'admin'
            ? [['admin', 'Verwaltung', 'Admin']]
            : []),
        ].map(([key, label, short]) => (
          <button
            key={key}
            aria-current={page === key ? 'page' : undefined}
            aria-label={label}
            onClick={() => setPage(key)}
          >
            <span className="nav-full" aria-hidden="true">
              {label}
            </span>
            <span className="nav-short" aria-hidden="true">
              {short}
            </span>
          </button>
        ))}
      </nav>
      <main>
        {accountOpen && (
          <section>
            <div className="title">
              <h2>
                <Trans>Mein Konto</Trans>
              </h2>
              <button className="quiet" onClick={() => setAccountOpen(false)}>
                <Trans>Schließen</Trans>
              </button>
            </div>
            <PasswordSettings onChanged={passwordChanged} />
          </section>
        )}
        {state.config.testMode && (
          <p className="test-banner" role="status">
            <Trans>Lokale Testinstanz · keine Bankverbindung</Trans>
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
                    : page === 'office'
                      ? t('Bürokalender')
                      : page === 'reports'
                        ? t('Jahresprüfung')
                        : t('Verwaltung')}
            </h1>
            <p>
              {page === 'inbox'
                ? 'Jetzt hochladen, später in Ruhe zuordnen.'
                : page === 'office'
                  ? 'Freie Zeiten finden und das gemeinsame Büro reservieren.'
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
        {(page === 'accounts' ||
          page === 'admin' ||
          state.bank?.reauthorizationRequired) && (
          <details
            className="bank"
            open={state.bank?.reauthorizationRequired === true}
          >
            <summary>
              <Trans>Importstatus und Verbindung</Trans>
            </summary>
            <p role="status">
              <Trans>Bankimport:</Trans>{' '}
              {state.bank?.state === 'ok'
                ? `${t('Letzter Erfolg')} ${new Date(state.bank.lastSuccess).toLocaleString('de-DE')}`
                : state.bank?.message || t('Noch nicht eingerichtet')}
              {state.bank?.reauthorizationRequired &&
                ' · Autorisierung in Actual erneuern'}
            </p>
          </details>
        )}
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
            <Deposits state={state} busy={busy} run={run} />
            <OverpaymentRefunds state={state} busy={busy} run={run} />
            <details className="panel-details">
              <summary>
                <Trans>Zuschüsse und Bankgebühren verwalten</Trans>
              </summary>
              <Financing
                state={state}
                busy={busy}
                run={state.user.role === 'admin' ? run : undefined}
              />
            </details>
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
                  <details className="upload-advanced">
                    <summary>
                      <Trans>Jahr und Gruppierung anpassen</Trans> ·{' '}
                      {budgetYear}
                    </summary>
                    <div className="formgrid">
                      {' '}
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
                  </details>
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
                  onChange={e => {
                    setAll(e.target.checked);
                    setSelected([]);
                  }}
                />{' '}
                <Trans>Alle anzeigen</Trans>
              </label>
            </div>
            <div className="list-filters">
              <label>
                <Trans>Belege durchsuchen</Trans>
                <input
                  type="search"
                  value={receiptQuery}
                  onChange={event => {
                    setReceiptQuery(event.target.value);
                    setSelected([]);
                  }}
                />
              </label>
              <label>
                <Trans>Belegstatus</Trans>
                <select
                  aria-label={t('Belegstatus')}
                  value={receiptFilter}
                  onChange={event => {
                    setReceiptFilter(event.target.value);
                    setSelected([]);
                  }}
                >
                  <option value="all">
                    <Trans>Alle Belege</Trans>
                  </option>
                  <option value="open">
                    <Trans>Noch zu bearbeiten</Trans>
                  </option>
                  <option value="linked">
                    <Trans>Mit Zahlung verknüpft</Trans>
                  </option>
                </select>
              </label>
              {(receiptQuery || receiptFilter !== 'all') && (
                <button
                  className="quiet"
                  onClick={() => {
                    setReceiptQuery('');
                    setReceiptFilter('all');
                    setSelected([]);
                  }}
                >
                  <Trans>Belegfilter zurücksetzen</Trans>
                </button>
              )}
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
                  Keine Belege in dieser Ansicht. Auswahl und Suchbegriff prüfen
                  oder neue Rechnungen hochladen.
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
            <div className="list-filters">
              <label>
                <Trans>Umsätze durchsuchen</Trans>
                <input
                  type="search"
                  value={transactionQuery}
                  onChange={event => setTransactionQuery(event.target.value)}
                />
              </label>
              <label>
                <Trans>Umsätze anzeigen</Trans>
                <select
                  aria-label={t('Umsätze anzeigen')}
                  value={transactionFilter}
                  onChange={event => setTransactionFilter(event.target.value)}
                >
                  <option value="all">
                    <Trans>Alle Umsätze</Trans>
                  </option>
                  <option value="missing">
                    <Trans>Ohne vollständigen Beleg</Trans>
                  </option>
                  <option value="expenses">
                    <Trans>Auszahlungen</Trans>
                  </option>
                  <option value="income">
                    <Trans>Eingänge</Trans>
                  </option>
                </select>
              </label>
              {(transactionQuery || transactionFilter !== 'all') && (
                <button
                  className="quiet"
                  onClick={() => {
                    setTransactionQuery('');
                    setTransactionFilter('all');
                  }}
                >
                  <Trans>Umsatzfilter zurücksetzen</Trans>
                </button>
              )}
            </div>
            <p className="result-count">
              {visibleTransactions.length} / {state.transactions.length}{' '}
              <Trans>Umsätze angezeigt</Trans>
            </p>
            <div className="ledger">
              {visibleTransactions.length ? (
                visibleTransactions.map(transaction => (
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
                        {state.directExpenses.some(
                          row => row.transactionId === transaction.id,
                        )
                          ? t(
                              'Ohne Rechnung zugeordnet · Nachweisprüfung offen',
                            )
                          : transaction.amountCents >= 0
                            ? state.depositRefunds.some(
                                r => r.transactionId === transaction.id,
                              )
                              ? t('Pfandrückzahlung zugeordnet')
                              : state.overpaymentRefunds.some(
                                    r => r.transactionId === transaction.id,
                                  )
                                ? t('Überzahlung zurückgezahlt')
                                : t('Einnahme')
                            : state.missing.includes(transaction.id)
                              ? t('Beleg fehlt')
                              : t('Beleg verknüpft')}
                      </small>
                    </div>
                    <strong className="amount">
                      {euro(transaction.amountCents)}
                    </strong>
                    {transaction.amountCents < 0 && (
                      <PendingExpense
                        state={state}
                        transaction={transaction}
                        run={run}
                        busy={busy}
                      />
                    )}
                    {transaction.amountCents < 0 && (
                      <DirectExpense
                        key={
                          state.directExpenses.find(
                            row => row.transactionId === transaction.id,
                          )?.id || transaction.id
                        }
                        state={state}
                        transaction={transaction}
                        run={run}
                        busy={busy}
                      />
                    )}
                    {transaction.amountCents < 0 &&
                      !state.directExpenses.some(
                        row =>
                          row.transactionId === transaction.id &&
                          row.basis.kind !== 'pending',
                      ) && (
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
                  <Trans>
                    Keine passenden Umsätze. Auswahl und Suchbegriff prüfen.
                  </Trans>
                </p>
              )}
            </div>
          </>
        )}
        {page === 'reports' && (
          <>
            <details className="panel-details">
              <summary>
                <Trans>Zuschüsse und Bankgebühren prüfen</Trans>
              </summary>
              <Financing state={state} />
            </details>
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
        {page === 'office' && (
          <>
            <OfficeCalendar user={state.user} refreshKey={state} />
            <CalendarUsers busy={busy} refreshKey={state} run={run} />
          </>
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
if (root) {
  void retireLegacyWorkers().then(reloading => {
    if (!reloading) createRoot(root).render(<App />);
  });
}
