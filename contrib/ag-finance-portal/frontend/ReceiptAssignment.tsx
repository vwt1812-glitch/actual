import { useState } from 'react';
import { Trans } from 'react-i18next';

import type { Assignment } from '../src/domain.ts';
import type { Document } from '../src/store.ts';

import { CostNote, CostOptions } from './CostOptions.tsx';
import { t } from './i18n.ts';
import { api, euro } from './shared.ts';
import type { State } from './shared.ts';

export function ReceiptAssignment({
  document: doc,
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
  const owner = state.users.find(user => user.id === doc.owner)!;
  const ownFund = owner.defaultFund;
  const [kind, setKind] = useState<Assignment['kind']>(
    doc.assignment?.kind || 'group',
  );
  const [fund, setFund] = useState(
    doc.assignment && doc.assignment.kind !== 'general'
      ? doc.assignment.fund
      : ownFund,
  );
  const [category, setCategory] = useState(doc.assignment?.costTag || '');
  const [year, setYear] = useState(
    doc.assignment?.budgetYear ||
      Number((doc.fields.date || String(state.budgets.year)).slice(0, 4)),
  );
  const targetFund = kind === 'general' ? state.config.funds[4].key : fund;
  const savedAccount = state.budgets.accounts.find(
    account => account.key === doc.assignment?.fund,
  );
  const covered = state.links
    .filter(link => link.document === doc.id)
    .reduce((sum, link) => sum + link.amount, 0);
  const generalUnavailable =
    state.budgets.year === year &&
    state.budgets.accounts[4].availableCents <= 0 &&
    doc.assignment?.kind !== 'general';
  return (
    <section className="receipt-assignment">
      <h3>
        <Trans>Kategorie und Budget dieser Rechnung</Trans>
      </h3>
      <div className="formgrid">
        <label>
          <Trans>Kostenart</Trans>
          <select
            aria-label={t('Kostenart dieser Rechnung')}
            disabled={!editable || busy}
            value={category}
            onChange={event => setCategory(event.target.value)}
          >
            <option value="">
              <Trans>Bitte wählen</Trans>
            </option>
            <CostOptions
              categories={state.config.costTags}
              current={category}
            />
          </select>
        </label>
        <label>
          <Trans>Welches Budget belasten?</Trans>
          <select
            aria-label={t('Budget dieser Rechnung')}
            disabled={!editable || busy}
            value={kind}
            onChange={event => {
              setKind(event.target.value as Assignment['kind']);
              if (
                event.target.value === 'group' ||
                event.target.value === 'personal'
              ) {
                setFund(ownFund);
              }
            }}
          >
            <option value="group">
              {t('Gruppierung der hochladenden Person')}:{' '}
              {
                state.config.funds.find(account => account.key === ownFund)
                  ?.name
              }
            </option>
            <option value="personal">
              <Trans>Private Auslage für die eigene Gruppierung</Trans>
            </option>
            <option value="general" disabled={generalUnavailable}>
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
          <Trans>Jahr der Ausgabe</Trans>
          <input
            aria-label={t('Budgetjahr dieser Rechnung')}
            type="number"
            min="2020"
            max="2099"
            disabled={!editable || busy}
            value={year}
            onChange={event => setYear(Number(event.target.value))}
          />
        </label>
        {state.user.role === 'admin' &&
          kind !== 'general' &&
          kind !== 'shared' && (
            <label>
              <Trans>Abweichende Gruppierung (Admin)</Trans>
              <select
                aria-label={t('Abweichende Gruppierung dieser Rechnung')}
                disabled={!editable || busy}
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
      <CostNote categories={state.config.costTags} current={category} />
      {kind === 'general' && generalUnavailable && (
        <p role="alert">
          <Trans>
            AG Allgemein hat kein verfügbares Guthaben. Bitte die eigene
            Gruppierung oder gemeinsame Aufteilung wählen.
          </Trans>
        </p>
      )}
      <button
        disabled={
          !editable ||
          busy ||
          !category ||
          state.config.costTags.find(tag => tag.tag === category)
            ?.selectable === false ||
          (kind === 'general' && generalUnavailable)
        }
        onClick={() =>
          void run(() =>
            api('batch', {
              items: [
                {
                  id: doc.id,
                  version: doc.version,
                  assignment: {
                    responsible: doc.assignment?.responsible || doc.owner,
                    fund: targetFund,
                    costTag: category,
                    kind,
                    budgetYear: year,
                    eligible: false,
                  },
                },
              ],
            }),
          )
        }
      >
        <Trans>Kategorie und Budget speichern</Trans>
      </button>
      {doc.assignment && (
        <p>
          <Trans>Gespeichert:</Trans>{' '}
          {doc.assignment.kind === 'shared'
            ? t('Gemeinsame Aufteilung 2:1:1:1')
            : state.config.funds.find(
                account => account.key === doc.assignment?.fund,
              )?.name}{' '}
          ·{' '}
          {
            state.config.costTags.find(
              tag => tag.tag === doc.assignment?.costTag,
            )?.label
          }
          .{' '}
          {doc.fields.amountCents ? (
            <>
              <Trans>Rechnungsbetrag:</Trans> {euro(doc.fields.amountCents)} ·{' '}
              <Trans>Mit Bankumsatz verknüpft:</Trans> {euro(covered)}.
            </>
          ) : (
            <Trans>
              Der Rechnungsbetrag muss noch erkannt oder ergänzt werden.
            </Trans>
          )}{' '}
          {doc.fields.amountCents && !covered ? (
            <Trans>
              Bis zur Verknüpfung wird der Betrag als offener Beleg reserviert.
            </Trans>
          ) : null}{' '}
          {savedAccount &&
          year === state.budgets.year &&
          doc.assignment.kind !== 'shared' ? (
            <>
              <Trans> Im Budget derzeit verfügbar:</Trans>{' '}
              {euro(savedAccount.availableCents)}.
            </>
          ) : null}
        </p>
      )}
    </section>
  );
}
