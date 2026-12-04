/* oxlint-disable actual/no-anchor-tag -- Original receipt downloads use authenticated native URLs. */
import { Trans } from 'react-i18next';

import { euro } from './shared.ts';
import type { State } from './shared.ts';

export function LinkedReceipts({
  state,
  transactionId,
}: {
  state: State;
  transactionId: string;
}) {
  const links = state.links.filter(
    link => link.transactionId === transactionId,
  );
  if (!links.length) return null;
  const fee = state.financing.fees.find(
    row => row.transaction.id === transactionId,
  )?.allocation;
  return (
    <div className="linked-receipts">
      <h3>
        <Trans>Verknüpfte Rechnungen</Trans>
      </h3>
      <ul>
        {links.map(link => {
          const doc = state.documents.find(doc => doc.id === link.document);
          if (!doc) return null;
          const category = state.config.costTags.find(
            category =>
              category.tag === (fee?.costTag || doc.assignment?.costTag),
          );
          const fund = state.config.funds.find(
            fund => fund.key === (fee?.fund || doc.assignment?.fund),
          );
          return (
            <li key={doc.id}>
              <a href={`/api/documents/${doc.id}/download`}>{doc.name}</a> ·{' '}
              {euro(link.amount)} <Trans>zugeordnet</Trans>
              <br />
              {doc.fields.invoice && <>{doc.fields.invoice} · </>}
              {category?.label || <Trans>Kostenart fehlt</Trans>} ·{' '}
              {!fee && doc.assignment?.kind === 'shared' ? (
                <Trans>Gemeinsam 2:1:1:1</Trans>
              ) : (
                fund?.name || <Trans>Budget fehlt</Trans>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
