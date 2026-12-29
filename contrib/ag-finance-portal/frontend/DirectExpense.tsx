import { useState } from 'react';
import { Trans } from 'react-i18next';

import type { Transaction } from '../src/domain.ts';
import type { ExpenseBasis } from '../src/non-invoice.ts';

import { CostOptions } from './CostOptions.tsx';
import { t } from './i18n.ts';
import { api, euro } from './shared.ts';
import type { State } from './shared.ts';

export function DirectExpense({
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
  const [basisId, setBasisId] = useState('');
  const [kind, setKind] = useState<ExpenseBasis['kind']>('payroll');
  const [fund, setFund] = useState(
    state.config.funds
      .slice(0, 4)
      .some(row => row.key === state.user.defaultFund)
      ? state.user.defaultFund
      : '',
  );
  const [label, setLabel] = useState('');
  const [reference, setReference] = useState('');
  const [from, setFrom] = useState(transaction.date.slice(0, 7) + '-01');
  const [through, setThrough] = useState('');
  const [period, setPeriod] = useState(transaction.date.slice(0, 7));
  const [costTag, setCostTag] = useState('');
  const [evidence, setEvidence] = useState('');
  const [unchanged, setUnchanged] = useState(false);
  const [notCouncilMember, setNotCouncilMember] = useState(false);
  const [confirmRemoval, setConfirmRemoval] = useState(false);
  const saved = state.directExpenses.find(
    row => row.transactionId === transaction.id,
  );
  const available = state.expenseBases.filter(
    row => state.user.role === 'admin' || row.fund === state.user.defaultFund,
  );
  const basis = available.find(row => row.id === basisId);
  const alreadyUsed =
    state.links.some(row => row.transactionId === transaction.id) ||
    state.repayments.some(row => row.transactionId === transaction.id) ||
    state.financing.fees.some(
      row => row.transaction.id === transaction.id && row.allocation,
    );
  if (saved?.basis.kind === 'pending') return null;
  if (saved) {
    return (
      <section
        className="direct-expense"
        aria-label={t('Zuordnung ohne Rechnung')}
      >
        <h3>
          <Trans>Ohne Rechnung zugeordnet</Trans> · {euro(saved.amountCents)}
        </h3>
        <p>
          {state.config.funds.find(row => row.key === saved.fund)?.name} ·{' '}
          {saved.basis.label} · {saved.period}
        </p>
        <p>
          <Trans>Vertrags-/Beschlussreferenz:</Trans> {saved.basis.reference}
        </p>
        <p>
          <Trans>Abrechnungs-/Tätigkeitsnachweis:</Trans> {saved.evidence}
        </p>
        <p role="status">
          <Trans>
            Budget belastet. Externe Nachweise und Förderfähigkeit sind noch zu
            prüfen. Es wurde keine Rechnung erzeugt.
          </Trans>
        </p>
        {(saved.owner === state.user.id || state.user.role === 'admin') && (
          <>
            <label className="check">
              <input
                type="checkbox"
                checked={confirmRemoval}
                onChange={event => setConfirmRemoval(event.target.checked)}
              />
              <Trans>
                Diese Zuordnung aufheben; Bankumsatz bleibt erhalten
              </Trans>
            </label>
            <button
              className="quiet"
              disabled={busy || !confirmRemoval}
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
  if (alreadyUsed) return null;
  return (
    <details className="direct-expense">
      <summary>
        <Trans>
          Ohne neue Rechnung zuordnen: Personal oder Aufwandsentschädigung
        </Trans>
      </summary>
      <p>
        <Trans>
          Vertrag oder Beschluss einmal als Referenz hinterlegen und für mehrere
          Zahlungen verwenden. Originale bleiben extern: keine Personalakten
          oder sensiblen Vertragsinhalte hier eintragen. Die Zuordnung ersetzt
          keine Nachweisprüfung.
        </Trans>
      </p>
      <label>
        <Trans>Bestehende Grundlage</Trans>
        <select
          value={basisId}
          onChange={event => {
            setBasisId(event.target.value);
            setCostTag('');
          }}
        >
          <option value="">
            <Trans>Grundlage auswählen</Trans>
          </option>
          {available.map(row => (
            <option key={row.id} value={row.id}>
              {row.label} ·{' '}
              {state.config.funds.find(f => f.key === row.fund)?.name}
            </option>
          ))}
          <option value="new">
            <Trans>Neue Vertrags-/Beschlussreferenz</Trans>
          </option>
        </select>
      </label>
      {basisId === 'new' && (
        <fieldset>
          <legend>
            <Trans>Wiederverwendbare Grundlage</Trans>
          </legend>
          <div className="list-filters">
            <label>
              <Trans>Zahlungsart</Trans>
              <select
                value={kind}
                onChange={event =>
                  setKind(event.target.value as ExpenseBasis['kind'])
                }
              >
                <option value="payroll">
                  <Trans>Personalzahlung</Trans>
                </option>
                <option value="allowance">
                  <Trans>Aufwandsentschädigung – Prüfung erforderlich</Trans>
                </option>
              </select>
            </label>
            <label>
              <Trans>Gruppierung</Trans>
              <select
                aria-label={t('Gruppierung')}
                value={fund}
                onChange={event => setFund(event.target.value)}
              >
                <option value="">
                  <Trans>Gruppierung wählen</Trans>
                </option>
                {state.config.funds
                  .slice(0, 4)
                  .filter(
                    row =>
                      state.user.role === 'admin' ||
                      row.key === state.user.defaultFund,
                  )
                  .map(row => (
                    <option key={row.key} value={row.key}>
                      {row.name}
                    </option>
                  ))}
              </select>
            </label>
            <label>
              <Trans>Kurze Bezeichnung</Trans>
              <input
                value={label}
                maxLength={120}
                onChange={event => setLabel(event.target.value)}
              />
            </label>
            <label>
              <Trans>Vertrags-/Beschlussreferenz und Aufbewahrungsort</Trans>
              <input
                value={reference}
                maxLength={400}
                onChange={event => setReference(event.target.value)}
              />
            </label>
            <label>
              <Trans>Gültig ab</Trans>
              <input
                type="date"
                value={from}
                onChange={event => setFrom(event.target.value)}
              />
            </label>
            <label>
              <Trans>Gültig bis (optional)</Trans>
              <input
                type="date"
                value={through}
                onChange={event => setThrough(event.target.value)}
              />
            </label>
          </div>
          <button
            disabled={
              busy ||
              !fund ||
              label.trim().length < 3 ||
              reference.trim().length < 5 ||
              !from
            }
            onClick={() =>
              void run(async () => {
                const created = await api<ExpenseBasis>('expense-bases', {
                  kind,
                  fund,
                  label,
                  reference,
                  from,
                  through,
                });
                setBasisId(created.id);
              })
            }
          >
            <Trans>Grundlage speichern</Trans>
          </button>
        </fieldset>
      )}
      {basis && (
        <>
          <p>{basis.reference}</p>
          {basis.kind === 'allowance' && (
            <p role="alert">
              <Trans>
                Aufwandsentschädigungen sind nicht pauschal förderfähig.
                Zusätzliche Entschädigungen für Ratsmitglieder hier nicht
                zuordnen. Grundlage, Tätigkeit und Zulässigkeit müssen gesondert
                geprüft werden.
              </Trans>
            </p>
          )}
          <div className="list-filters">
            <label>
              <Trans>Leistungs-/Abrechnungsmonat</Trans>
              <input
                type="month"
                value={period}
                onChange={event => setPeriod(event.target.value)}
              />
            </label>
            <label>
              <Trans>Positivlisten-Kategorie</Trans>
              <select
                value={costTag}
                onChange={event => setCostTag(event.target.value)}
              >
                <option value="">
                  <Trans>Bitte wählen</Trans>
                </option>
                <CostOptions
                  categories={state.config.costTags.filter(
                    row =>
                      basis.kind !== 'payroll' ||
                      row.tag === 'mw-personal' ||
                      /personal|geh[aä]lt/i.test(row.label),
                  )}
                  current={costTag}
                />
              </select>
            </label>
          </div>
          <label>
            <Trans>
              Abrechnungs-/Tätigkeitsnachweis: Referenz und Zahlungsgrund
            </Trans>
            <textarea
              value={evidence}
              maxLength={700}
              onChange={event => setEvidence(event.target.value)}
            />
          </label>
          {basis.kind === 'payroll' ? (
            <label className="check">
              <input
                type="checkbox"
                checked={unchanged}
                onChange={event => setUnchanged(event.target.checked)}
              />
              <Trans>
                Angaben gegenüber der letzten ordnungsgemäßen Abrechnung
                unverändert; deren Referenz ist oben angegeben
              </Trans>
            </label>
          ) : (
            <label className="check">
              <input
                type="checkbox"
                checked={notCouncilMember}
                onChange={event => setNotCouncilMember(event.target.checked)}
              />
              <Trans>Empfänger ist kein Stadtratsmitglied</Trans>
            </label>
          )}
          <p>
            <Trans>
              Die tatsächliche Zahlung belastet die Gruppierung einmal.
              Förderfähigkeit und externe Nachweise bleiben ausdrücklich
              prüfbedürftig.
            </Trans>
          </p>
          <button
            disabled={
              busy ||
              !period ||
              !costTag ||
              evidence.trim().length < 12 ||
              (basis.kind === 'allowance' && !notCouncilMember)
            }
            onClick={() =>
              void run(() =>
                api('direct-expenses', {
                  transactionId: transaction.id,
                  expected: transaction,
                  basisId: basis.id,
                  period,
                  costTag,
                  evidence,
                  unchanged,
                  recipientIsCouncilMember: !notCouncilMember,
                }),
              )
            }
          >
            <Trans>Zahlung ohne Rechnung der Gruppierung zuordnen</Trans>
          </button>
        </>
      )}
    </details>
  );
}
