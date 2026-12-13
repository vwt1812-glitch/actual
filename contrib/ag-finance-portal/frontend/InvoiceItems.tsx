import { Trans } from 'react-i18next';

import type { Fields } from '../src/domain.ts';

import { t } from './i18n.ts';
import { euro } from './shared.ts';

export function InvoiceItems({
  fields,
  onChange,
}: {
  fields: Fields;
  onChange?: (value: Fields) => void;
}) {
  if (!fields.invoiceItems) return null;
  return (
    <div className="invoice-items">
      <h3>
        {fields.invoiceItems.length} <Trans>Rechnungen in dieser PDF</Trans>
      </h3>
      <ol>
        {fields.invoiceItems.map((item, index) => (
          <li key={`${item.invoice}-${index}`}>
            <div>
              <strong>{item.invoice}</strong>
              <span>
                {item.payee || t('Aussteller bitte im Original prüfen')}
              </span>
              <small>
                <Trans>Seiten:</Trans> {item.pages.join(', ')}
                {item.date ? ` · ${item.date}` : ''}
              </small>
            </div>
            {onChange ? (
              <label>
                <Trans>Betrag in Cent</Trans>
                <input
                  aria-label={`${t('Betrag Rechnung')} ${index + 1}`}
                  type="number"
                  min="0"
                  step="1"
                  value={item.amountCents ?? ''}
                  onChange={event => {
                    const amount =
                      event.target.value === ''
                        ? undefined
                        : Number(event.target.value);
                    const invoiceItems = fields.invoiceItems!.map((old, i) =>
                      i === index ? { ...old, amountCents: amount } : old,
                    );
                    onChange({
                      ...fields,
                      invoiceItems,
                      amountCents: invoiceItems.every(
                        row =>
                          Number.isSafeInteger(row.amountCents) &&
                          row.amountCents! >= 0,
                      )
                        ? invoiceItems.reduce(
                            (sum, row) => sum + row.amountCents!,
                            0,
                          )
                        : undefined,
                    });
                  }}
                />
              </label>
            ) : (
              <strong>
                {item.amountCents === undefined
                  ? t('Betrag fehlt')
                  : euro(item.amountCents)}
              </strong>
            )}
          </li>
        ))}
      </ol>
      <p className="invoice-total">
        <Trans>Gesamtsumme:</Trans>{' '}
        <strong>
          {fields.amountCents === undefined
            ? t('Einzelbeträge ergänzen')
            : euro(fields.amountCents)}
        </strong>
      </p>
      <p className="meta">
        <Trans>
          Kategorie und Budget gelten für die gesamte PDF. Für unterschiedliche
          Zuordnungen die Rechnungen getrennt hochladen.
        </Trans>
      </p>
      <p className="meta">
        <Trans>
          Bei getrennten Abbuchungen können die Zahlungen unter „Teilzahlungen /
          Sammelerstattung aufteilen" gemeinsam zugeordnet werden.
        </Trans>
      </p>
    </div>
  );
}
