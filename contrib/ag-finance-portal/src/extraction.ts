import type { Fields } from './domain.ts';

export function invoiceFields(text: string): Fields {
  const money = (value: string) => {
    const decimal = Math.max(value.lastIndexOf(','), value.lastIndexOf('.'));
    return (
      Number(value.slice(0, decimal).replace(/\D/g, '')) * 100 +
      Number(value.slice(decimal + 1))
    );
  };
  const amountPattern = /\b(?:\d{1,3}(?:[.,]\d{3})+|\d+)[,.]\d{2}\b/g;
  const totals: number[] = [];
  for (const line of text.split(/\r?\n/)) {
    if (
      /zahlbetrag|rechnungsbetrag|gesamtbetrag|endbetrag|gesamtpreis|bruttobetrag|grand\s+total|amount\s+due|total\s+due|(?:^|\s)gesamt\s*[:\s]/i.test(
        line,
      ) &&
      !/ust\.?\s*gesamt|vat\s*total/i.test(line)
    ) {
      const amounts = [...line.matchAll(amountPattern)];
      if (amounts.length) totals.push(money(amounts.at(-1)![0]));
    }
  }
  if (!totals.length) {
    for (const match of text.matchAll(
      /(?:EUR|€)\s*([\d.,]+[,.]\d{2})|([\d.,]+[,.]\d{2})\s*(?:EUR|€)/g,
    )) {
      const value = match[1] || match[2];
      if (/^(?:\d{1,3}(?:[.,]\d{3})+|\d+)[,.]\d{2}$/.test(value)) {
        totals.push(money(value));
      }
    }
  }
  const months = [
    'januar|january',
    'februar|february',
    'märz|maerz|march',
    'april',
    'mai|may',
    'juni|june',
    'juli|july',
    'august',
    'september',
    'oktober|october',
    'november',
    'dezember|december',
  ];
  const labelled =
    text.match(
      /(?:rechnungsdatum|lieferdatum|invoice\s+date|date\s+of\s+invoice)[\s\S]{0,180}/i,
    )?.[0] || text;
  const numeric = labelled.match(/\b(\d{1,2})\.(\d{1,2})\.(20\d{2})\b/);
  const iso = labelled.match(/\b(20\d{2})-(\d{2})-(\d{2})\b/);
  const named = labelled.match(
    new RegExp(
      `\\b(\\d{1,2})\\.?\\s+(${months.join('|')})\\s+(20\\d{2})\\b`,
      'i',
    ),
  );
  let date = numeric
    ? `${numeric[3]}-${numeric[2].padStart(2, '0')}-${numeric[1].padStart(2, '0')}`
    : iso?.[0];
  if (named) {
    date = `${named[3]}-${String(months.findIndex(month => new RegExp(`^(?:${month})$`, 'i').test(named[2])) + 1).padStart(2, '0')}-${named[1].padStart(2, '0')}`;
  }
  if (
    date &&
    (!Number.isFinite(Date.parse(date)) ||
      new Date(date).toISOString().slice(0, 10) !== date)
  ) {
    date = undefined;
  }
  const lines = text.split(/\r?\n/);
  let payee: string | undefined;
  for (let i = 0; i < lines.length; i++) {
    const marker = /verkauft\s+von|leistungserbringer|supplier|seller/i.exec(
      lines[i],
    );
    if (!marker) continue;
    const inline = lines[i]
      .slice(marker.index + marker[0].length)
      .replace(/^\s*:\s*/, '')
      .trim();
    payee =
      inline ||
      lines
        .slice(i + 1, i + 5)
        .map(line => line.slice(marker.index).trim())
        .find(Boolean);
    if (payee) {
      payee = payee.split(/\s{2,}/)[0].slice(0, 250);
      break;
    }
  }
  const invoice = text.match(
    /(?:Rechnungsnummer|Rechnung(?:s?-?Nr\.?)|Invoice\s*(?:number|no\.?|#))\s*[:#]?\s*([\w/-]+)/i,
  )?.[1];
  const iban = text
    .match(/\b[A-Z]{2}\d{2}(?:[ ]?[A-Z0-9]){11,30}\b/)?.[0]
    .replaceAll(' ', '');
  return {
    ...(totals.length ? { amountCents: Math.max(...totals) } : {}),
    ...(date ? { date } : {}),
    ...(invoice ? { invoice } : {}),
    ...(iban ? { iban } : {}),
    ...(payee ? { payee } : {}),
  };
}
