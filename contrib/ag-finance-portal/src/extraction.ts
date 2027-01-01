import type { Fields, InvoiceItem } from './domain.ts';

function recognizedIBAN(text: string) {
  const lengths: Record<string, number> = {
    DE: 22,
    AT: 20,
    CH: 21,
    NL: 18,
    FR: 27,
    BE: 16,
    ES: 24,
    IT: 27,
    LU: 20,
    GB: 22,
    IE: 22,
    PL: 28,
    CZ: 24,
    SK: 24,
    DK: 18,
    SE: 24,
    FI: 18,
    NO: 15,
    PT: 25,
    GR: 27,
    HU: 28,
    RO: 24,
    HR: 21,
    SI: 19,
    LT: 20,
    LV: 21,
    EE: 20,
  };
  for (const match of text.matchAll(
    /\b[A-Z]{2}\d{2}(?:[ ]?[A-Z0-9]){11,30}\b/g,
  )) {
    const raw = match[0].replaceAll(' ', '');
    const length = lengths[raw.slice(0, 2)];
    if (!length || raw.length < length) continue;
    const candidate = raw.slice(0, length);
    let remainder = 0;
    for (const c of candidate.slice(4) + candidate.slice(0, 4)) {
      for (const digit of /[A-Z]/.test(c) ? String(c.charCodeAt(0) - 55) : c) {
        remainder = (remainder * 10 + Number(digit)) % 97;
      }
    }
    if (remainder === 1) return candidate;
  }
}

function singleInvoiceFields(text: string): Fields {
  const money = (value: string) => {
    const decimal = Math.max(value.lastIndexOf(','), value.lastIndexOf('.'));
    return (
      Number(value.slice(0, decimal).replace(/\D/g, '')) * 100 +
      Number(value.slice(decimal + 1))
    );
  };
  // Keep the search bounded even for long, malformed OCR digit runs.
  const moneyToken = String.raw`(?:\d{1,3}(?:[.,]\d{3}){1,4}|\d{1,14})[,.]\d{2}`;
  const amountPattern = new RegExp(`(?:\\b|(?<=\\bEUR))${moneyToken}\\b`, 'gi');
  const billHeading =
    /zahlbetrag|rechnungsbetrag|rg\.?-?betrag|gesamtbetrag|gesamtsumme|endbetrag|gesamtpreis|bruttobetrag|invoice\s+total|grand\s+total|amount\s+due|total\s+due|zu\s+zahlen|(?:^|\s)(?:summe|total|brutto(?!\s+(?:netto|net|steuer|mwst)\b))(?=\s|:|$)/i;
  const payableHeading =
    /zahlbetrag|rechnungsbetrag|rg\.?-?betrag|gesamtbetrag|gesamtsumme|endbetrag|gesamtpreis|bruttobetrag|invoice\s+total|grand\s+total|amount\s+due|total\s+due|zu\s+zahlen|(?:^|\s)brutto(?!\s+(?:netto|net|steuer|mwst)\b)(?=\s|:|$)/i;
  function excludedAmountLine(line: string) {
    const gross =
      /brutto|gross|invoice\s+total|grand\s+total|amount\s+due|total\s+due|zahlbetrag|endbetrag|(?:inkl\.?|incl\.?)\s*(?:ust\.?|mwst\.?|vat|tax)/i.test(
        line,
      );
    const netMarker =
      /\b(?:netto|net|sub[-\s]*total)\b|gesamt[-\s]*netto|netto[-\s]*(?:gesamtbetrag|gesamtsumme|betrag|summe)|zwischensumme|(?:ohne|exkl\.?|excl\.?)\s*(?:ust\.?|mwst\.?|vat|tax)/i.exec(
        line,
      );
    const net = !!netMarker;
    const heading = billHeading.exec(line);
    const mixedColumns =
      !!heading &&
      heading.index > (netMarker?.index ?? -1) &&
      [...line.matchAll(amountPattern)].length > 1 &&
      /ust|mwst|vat|tax/i.test(line);
    return (
      (net && !gross && !mixedColumns) ||
      (/^\s*(?:ausgangssteuer|umsatzsteuer|steuerbetrag|ust\.?|mwst\.?|mehrwertsteuer|vat|tax)(?:\s|[.:])/i.test(
        line,
      ) &&
        !gross)
    );
  }
  const totals: number[] = [];
  const payableTotals: number[] = [];
  const tableLines = text.split(/\r?\n/);
  for (const [index, line] of tableLines.entries()) {
    if (
      (billHeading.test(line) || /(?:^|\s)gesamt\s*[:\s]/i.test(line)) &&
      (!excludedAmountLine(line) ||
        (![...line.matchAll(amountPattern)].length &&
          (!/\bsub[-\s]*total\b/i.test(line) || payableHeading.test(line)) &&
          billHeading.test(line))) &&
      !/ust\.?\s*gesamt|vat\s*total/i.test(line)
    ) {
      const amounts = [...line.matchAll(amountPattern)];
      if (amounts.length) {
        const amount = money(amounts.at(-1)![0]);
        totals.push(amount);
        if (payableHeading.test(line)) payableTotals.push(amount);
      }
      const heading = billHeading.exec(line);
      if (!amounts.length && heading) {
        // Layout-preserving PDF text can put the invoice total below a column
        // heading. Ignore net/tax columns to its left and page numbers to its right.
        for (const following of tableLines.slice(index + 1, index + 4)) {
          if (
            /^\s*(?:Euro\b|(?:Bar|Gegeben)\b|R[üu]ck|Kartenzahlung)/i.test(
              following,
            )
          ) {
            continue;
          }
          const candidates = [...following.matchAll(amountPattern)].filter(
            match => (match.index || 0) >= Math.max(0, heading.index - 12),
          );
          if (candidates.length) {
            totals.push(money(candidates[0][0]));
            if (payableHeading.test(line)) {
              payableTotals.push(money(candidates[0][0]));
            }
            break;
          }
        }
      }
    }
  }
  if (!totals.length) {
    // Till receipts distinguish the actual total from cash tendered/change.
    // A readable VAT table supplies an independent gross = net + VAT check.
    for (const [index, line] of tableLines.entries()) {
      if (!/brutto\s+netto\W+steuer/i.test(line)) continue;
      const grossRows: number[] = [];
      for (const row of tableLines.slice(index + 1, index + 5)) {
        if (!/\d[,.]\d{2}\s*%/.test(row)) continue;
        const values = [
          ...row.replace(/\d{1,2}[,.]\d{2}\s*%/g, '').matchAll(amountPattern),
        ].map(m => money(m[0]));
        const [gross, net, tax] = values.slice(-3);
        if (
          values.length >= 3 &&
          gross > 0 &&
          Math.abs(gross - net - tax) <= 1
        ) {
          grossRows.push(gross);
        }
      }
      if (grossRows.length) {
        totals.push(grossRows.reduce((sum, n) => sum + n, 0));
      }
    }
  }
  if (
    !totals.length &&
    !/r[üu]ck\s*ge\s*ld|gegeben\s*(?:eur|bar)|bar\s*gegeben|rabatt|discount|gutschein|preisvorteil/i.test(
      text,
    )
  ) {
    const eligible = tableLines
      .filter(line => !excludedAmountLine(line))
      .join('\n');
    const currencyAmount = new RegExp(
      `(?:EUR|€)\\s*(${moneyToken})\\b|\\b(${moneyToken})\\s*(?:EUR|€)`,
      'g',
    );
    for (const match of eligible.matchAll(currencyAmount)) {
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
  const numeric = labelled.match(/\b(\d{1,2})[./](\d{1,2})[./](20\d{2})\b/);
  const shortDate = labelled.match(
    /(?:datum|date)\s*:?\s*(\d{1,2})[.,/](\d{1,2})[.,/](\d{2})\b/i,
  );
  const iso = labelled.match(/\b(20\d{2})-(\d{2})-(\d{2})\b/);
  const named = labelled.match(
    new RegExp(
      `\\b(\\d{1,2})\\.?\\s+(${months.join('|')})\\s+(20\\d{2})\\b`,
      'i',
    ),
  );
  let date = numeric
    ? `${numeric[3]}-${numeric[2].padStart(2, '0')}-${numeric[1].padStart(2, '0')}`
    : iso?.[0] ||
      (shortDate
        ? `20${shortDate[3]}-${shortDate[2].padStart(2, '0')}-${shortDate[1].padStart(2, '0')}`
        : undefined);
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
  if (!payee) {
    // Repeated personal-name/brand letterheads are also suppliers, even when
    // no legal-form suffix or explicit seller label is printed.
    for (const line of lines.slice(0, 8)) {
      const header = line.trim();
      if (
        /^[\p{L}][\p{L}.'’-]*(?:\s+[\p{L}][\p{L}.'’-]*){1,3}\s*\|\s*[\p{L}][\p{L}\d .'’&/-]{1,80}$/u.test(
          header,
        ) &&
        lines.filter(row => row.includes(header)).length >= 2
      ) {
        payee = header;
        break;
      }
    }
  }
  if (!payee) {
    // Supplier letterheads often have no explicit "Seller" label. Restrict this
    // fallback to the header, never the recipient address or the bank footer.
    for (const line of lines.slice(0, 8)) {
      const column = line
        .split(/\s{2,}/)
        .find(part => /\b(?:GmbH|OHG|Ltd\.?)\b/i.test(part));
      const company = column?.match(
        /^(.+?\b(?:GmbH(?:\s*&\s*Co\.?\s*KG)?|OHG|Ltd\.?))/i,
      )?.[1];
      if (company) {
        payee = company.trim().slice(0, 250);
        break;
      }
    }
  }
  const invoice = text.match(
    /(?:Rechnungsnummer|Rechnung(?:s?-?Nr\.?)|Invoice\s*(?:number|no\.?|#))\s*[:#]?\s*([\w/-]+)/i,
  )?.[1];
  const iban = recognizedIBAN(text);
  const depositLines = tableLines.filter(
    line =>
      /pfand|leergut/i.test(line) &&
      !/r[üu]ck|retour|gutschrift/i.test(line) &&
      [...line.matchAll(amountPattern)].length > 0,
  );
  let depositUncertain = false;
  const depositAmounts = depositLines.flatMap(line => {
    const matches = [...line.matchAll(amountPattern)];
    const last = matches.at(-1);
    if (!last || /[-−]\s*(?:€|EUR)?\s*$/.test(line.slice(0, last.index))) {
      return [];
    }
    const quantity = line.match(/(\d{1,5})\s*[x*#&+]\s*(\d{1,4}[,.]\d{2})/i);
    if (
      quantity &&
      (matches.length < 2 ||
        Number(quantity[1]) * money(quantity[2]) !== money(last[0]))
    ) {
      depositUncertain = true;
      return [];
    }
    if (matches.length === 1 && /pfandart|\d+\s*[x*#&+]/i.test(line)) {
      depositUncertain = true;
      return [];
    }
    return [money(last[0])];
  });
  const depositTotalLine = depositLines.find(line =>
    /pfand\s*(?:gesamt|summe)|(?:gesamt|summe)\s*pfand/i.test(line),
  );
  const depositCents = depositTotalLine
    ? money([...depositTotalLine.matchAll(amountPattern)].at(-1)?.[0] || '0,00')
    : depositAmounts.reduce((sum, n) => sum + n, 0);
  const amountCents =
    payableTotals.filter(n => n > 0).at(-1) ??
    (totals.length ? Math.max(...totals) : undefined);
  return {
    ...(amountCents !== undefined ? { amountCents } : {}),
    ...(!depositUncertain &&
    depositCents > 0 &&
    amountCents !== undefined &&
    depositCents <= amountCents
      ? { depositCents }
      : {}),
    ...(date ? { date } : {}),
    ...(invoice ? { invoice } : {}),
    ...(iban ? { iban } : {}),
    ...(payee ? { payee } : {}),
  };
}

export function invoiceFields(text: string): Fields {
  const pages = text.split('\f');
  if (pages.length <= 1) return singleInvoiceFields(text);
  const groups: {
    invoice: string;
    payee?: string;
    texts: string[];
    pages: number[];
  }[] = [];
  let current: (typeof groups)[number] | undefined;
  for (const [index, page] of pages.entries()) {
    if (!page.trim()) continue;
    const fields = singleInvoiceFields(page);
    const ids = new Set(
      [
        ...page.matchAll(
          /(?:Rechnungsnummer|Rechnung(?:s?-?Nr\.?)|Invoice\s*(?:number|no\.?|#))\s*[:#]?\s*([\w/-]+)/gi,
        ),
      ].map(match => match[1].toUpperCase()),
    );
    if (ids.size > 1) {
      throw new Error(
        'Beleg: Mehrere Rechnungen auf derselben Seite bitte getrennt hochladen',
      );
    }
    if (!fields.invoice) {
      if (current) {
        current.texts.push(page);
        current.pages.push(index + 1);
      }
      continue;
    }
    const key = fields.invoice.toUpperCase();
    const candidates = groups.filter(
      group =>
        group.invoice.toUpperCase() === key &&
        (!fields.payee || !group.payee || fields.payee === group.payee),
    );
    if (candidates.length > 1) {
      throw new Error('Beleg: Rechnungsseiten nicht eindeutig zuordenbar');
    }
    current = candidates[0];
    if (!current) {
      current = {
        invoice: fields.invoice,
        payee: fields.payee,
        texts: [],
        pages: [],
      };
      groups.push(current);
    }
    current.texts.push(page);
    current.pages.push(index + 1);
  }
  if (groups.length < 2) return singleInvoiceFields(text);
  const invoiceItems: InvoiceItem[] = groups.map(group => ({
    ...singleInvoiceFields(group.texts.join('\n')),
    invoice: group.invoice,
    pages: group.pages,
  }));
  const amountCents = invoiceItems.every(item => item.amountCents !== undefined)
    ? invoiceItems.reduce((sum, item) => sum + item.amountCents!, 0)
    : undefined;
  const dates = new Set(invoiceItems.map(item => item.date));
  const payees = new Set(invoiceItems.map(item => item.payee));
  return {
    ...(amountCents !== undefined ? { amountCents } : {}),
    ...(dates.size === 1 && invoiceItems[0].date
      ? { date: invoiceItems[0].date }
      : {}),
    ...(payees.size === 1 && invoiceItems[0].payee
      ? { payee: invoiceItems[0].payee }
      : {}),
    invoiceItems,
  };
}
