import { createHash } from 'node:crypto';

import { cents, normalize, validateFields } from './domain.ts';
import type { Transaction } from './domain.ts';

export type BankRow = {
  date: string;
  valueDate?: string;
  amountCents: number;
  payee: string;
  notes: string;
  iban: string;
  currency: 'EUR';
  reference?: string;
};
export type BankFile = {
  account: string;
  format: 'csv' | 'pdf';
  rows: BankRow[];
  warnings: string[];
};
export type Decision = {
  key: string;
  row: BankRow;
  status: 'new' | 'duplicate' | 'review';
  transactionId?: string;
  candidates: string[];
  reason: string;
};
export function hash(value: string | Buffer) {
  return createHash('sha256').update(value).digest('hex');
}
export function bankDate(value: string): string {
  const date = value.trim();
  const match = date.match(/^(\d{1,2})\.(\d{1,2})\.(\d{2}|\d{4})$/);
  const iso = match
    ? `${match[3].length === 2 ? `${Number(match[3]) >= 70 ? '19' : '20'}${match[3]}` : match[3]}-${match[2].padStart(2, '0')}-${match[1].padStart(2, '0')}`
    : date;
  validateFields({ date: iso });
  if (!iso) throw new Error('CSV/PDF: Buchungsdatum fehlt');
  return iso;
}
export function bankAmount(value: string): number {
  let text = value.trim().replace(/\s|\u00a0|EUR|€/g, '');
  if (/S$/i.test(text)) {
    text = `-${text.slice(0, -1)}`;
  } else {
    text = text.replace(/H$/i, '');
  }
  if (text.endsWith('-')) text = `-${text.slice(0, -1)}`;
  if (!/^[+-]?(?:\d{1,3}(?:\.\d{3})+|\d+)(?:,\d{1,2})?$/.test(text)) {
    throw new Error('CSV/PDF: Betrag nicht eindeutig lesbar');
  }
  const negative = text.startsWith('-');
  const [whole, fraction = ''] = text
    .replace(/^[+-]/, '')
    .replaceAll('.', '')
    .split(',');
  return cents(
    (Number(whole) * 100 + Number(fraction.padEnd(2, '0'))) *
      (negative ? -1 : 1),
  );
}
export function csvCells(input: string, separator = ';'): string[][] {
  const rows: string[][] = [];
  let row: string[] = [],
    cell = '',
    quoted = false;
  const text = input
    .replace(/^\uFEFF/, '')
    .replaceAll('\r\n', '\n')
    .replaceAll('\r', '\n');
  for (let i = 0; i < text.length; i++) {
    const character = text[i];
    if (character === '"') {
      if (quoted && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else {
        quoted = !quoted;
      }
    } else if (!quoted && (character === separator || character === '\n')) {
      row.push(cell.trim());
      cell = '';
      if (character === '\n') {
        rows.push(row);
        row = [];
      }
    } else {
      cell += character;
    }
  }
  if (quoted) throw new Error('CSV: Nicht geschlossenes Anführungszeichen');
  if (cell || row.length) {
    row.push(cell.trim());
    rows.push(row);
  }
  return rows;
}
export function decodeCSV(data: Buffer): string {
  if (data[0] === 255 && data[1] === 254) {
    return new TextDecoder('utf-16le').decode(data);
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(data);
  } catch {
    return new TextDecoder('windows-1252').decode(data);
  }
}
const aliases = {
  date: ['buchungstag', 'buchungsdatum', 'buchung', 'date'],
  valueDate: ['valutadatum', 'wertstellung', 'valuta'],
  amount: ['betrag', 'umsatzbetrag', 'amountcents'],
  account: [
    'auftragskonto',
    'kontobezeichnung',
    'auftraggeberkonto',
    'eigeneiban',
    'account',
  ],
  payee: [
    'begunstigterzahlungspflichtiger',
    'beguenstigterzahlungspflichtiger',
    'zahlungsempfangerin',
    'zahlungsempfanger',
    'zahlungspflichtiger',
    'auftraggeberbegunstigter',
    'empfangerauftraggeber',
    'payee',
  ],
  iban: ['kontonummeriban', 'ibankontonummer', 'iban', 'gegenkonto'],
  notes: ['verwendungszweck', 'buchungsdetails', 'notes'],
  kind: ['buchungstext', 'buchungsart'],
  currency: ['wahrung', 'waehrung', 'currency'],
  reference: ['umsatzid', 'transaktionsid', 'buchungsreferenz', 'bankreferenz'],
  extra: ['kundenreferenzendtoend', 'endtoendreferenz'],
  status: ['info', 'status', 'buchungsstatus'],
};
export function parseSparkasseCSV(data: Buffer): BankFile {
  const text = decodeCSV(data);
  let table: string[][] = [],
    headerIndex = -1;
  for (const separator of [';', '\t', ',']) {
    const candidate = csvCells(text, separator);
    const index = candidate
      .slice(0, 30)
      .findIndex(
        row =>
          row.some(cell => aliases.date.includes(normalize(cell))) &&
          row.some(cell => aliases.amount.includes(normalize(cell))),
      );
    if (index >= 0) {
      table = candidate;
      headerIndex = index;
      break;
    }
  }
  if (headerIndex < 0) {
    throw new Error(
      'CSV: Sparkassen-Spalten für Buchungsdatum und Betrag fehlen. Bitte einen Umsatzexport verwenden.',
    );
  }
  const header = table[headerIndex].map(normalize);
  function index(key: keyof typeof aliases) {
    return header.findIndex(cell => aliases[key].includes(cell));
  }
  const positions = Object.fromEntries(
    Object.keys(aliases).map(key => [key, index(key as keyof typeof aliases)]),
  ) as Record<keyof typeof aliases, number>;
  if (positions.account < 0) {
    throw new Error(
      'CSV: Eigenes Konto fehlt im Export; eine Datei mit Auftragskonto/IBAN verwenden.',
    );
  }
  if (positions.payee < 0 || positions.notes < 0) {
    throw new Error(
      'CSV: Empfänger und Verwendungszweck müssen als getrennte Spalten enthalten sein.',
    );
  }
  const accounts = new Set<string>(),
    rows: BankRow[] = [];
  const warnings: string[] = [];
  let pendingCount = 0;
  const amountInCents = header[positions.amount] === 'amountcents';
  for (let i = headerIndex + 1; i < table.length; i++) {
    let cells = table[i];
    if (cells.every(cell => !cell)) continue;
    // Some Sparkasse exports append a delimiter to each data row, but not
    // to the header. Only this one extra, empty cell can be discarded.
    if (cells.length === header.length + 1 && cells.at(-1) === '') {
      cells = cells.slice(0, -1);
    }
    if (cells.length !== header.length) {
      throw new Error(
        `CSV: Zeile ${i + 1} hat eine abweichende Spaltenzahl; kein Import durchgeführt.`,
      );
    }
    const get = (key: keyof typeof aliases) =>
      positions[key] < 0 ? '' : cells[positions[key]].trim();
    const account = normalize(get('account'));
    if (!account) {
      throw new Error(`CSV: Eigenes Konto in Zeile ${i + 1} fehlt.`);
    }
    accounts.add(account);
    if (get('currency') && get('currency').toUpperCase() !== 'EUR') {
      throw new Error('CSV: Nur EUR-Umsätze sind für dieses Konto zugelassen.');
    }
    const pending = /vorgemerkt|reserviert|pending/i.test(
      `${get('status')} ${get('kind')}`,
    );
    const date = bankDate(get('date'));
    const valueDate = get('valueDate') ? bankDate(get('valueDate')) : undefined;
    if (amountInCents && !/^[+-]?\d+$/.test(get('amount'))) {
      throw new Error('CSV: Centbetrag fehlt oder ist ungültig');
    }
    const amountCents = amountInCents
      ? cents(Number(get('amount')))
      : bankAmount(get('amount'));
    const reference = /^(?:notprovided|nonref)$/i.test(
      normalize(get('reference')),
    )
      ? ''
      : get('reference');
    const extra = get('extra');
    const notes = [
      get('notes'),
      extra && !/^(notprovided|nonref)$/i.test(normalize(extra)) ? extra : '',
    ]
      .filter(Boolean)
      .join(' ');
    if (!get('payee') && !notes) {
      throw new Error(
        `CSV: Zeile ${i + 1} enthält weder Empfänger noch Verwendungszweck.`,
      );
    }
    if (pending) {
      pendingCount++;
      continue;
    }
    rows.push({
      date,
      valueDate,
      amountCents,
      payee: get('payee') || get('kind'),
      notes,
      iban: normalize(get('iban')),
      currency: 'EUR',
      ...(reference ? { reference } : {}),
    });
  }
  if (accounts.size !== 1) {
    throw new Error('CSV: Der Export muss genau ein eigenes Konto enthalten.');
  }
  if (!rows.length || rows.length > 10000) {
    throw new Error(
      'CSV: Keine gebuchten Umsätze oder mehr als 10000 Buchungen gefunden. Vorgemerkte Umsätze werden nicht übernommen.',
    );
  }
  if (pendingCount) {
    warnings.push(
      `${pendingCount === 1 ? '1 vorgemerkter Umsatz' : `${pendingCount} vorgemerkte Umsätze`} nicht übernommen. Bitte nach endgültiger Buchung erneut exportieren; überlappende Exporte werden abgeglichen.`,
    );
  }
  return { account: [...accounts][0], format: 'csv', rows, warnings };
}

export function parseSparkassePDF(text: string): BankFile {
  if (!/sparkasse/i.test(text)) {
    throw new Error(
      'PDF: Keine Sparkassen-Umsatzübersicht erkannt. Bitte CSV verwenden.',
    );
  }
  const accountMatch = text.match(
    /(?:IBAN|Auftragskonto|Kontonummer)\s*[:\s]+((?:DE\s*\d{2}(?:\s*\d){18})|\d{6,12})/i,
  );
  if (!accountMatch) {
    throw new Error(
      'PDF: Eigenes Konto konnte nicht eindeutig erkannt werden. Bitte CSV verwenden.',
    );
  }
  const rows: BankRow[] = [];
  const warnings = [
    'PDF-Zeilen müssen vor dem Buchen einzeln mit dem Original abgeglichen werden. CSV ist bei verfügbaren Exporten vorzuziehen.',
  ];
  let current: {
    date: string;
    valueDate?: string;
    body: string[];
    amount?: number;
  } | null = null;
  function finish() {
    if (!current) return;
    if (current.amount === undefined) {
      throw new Error(
        'PDF: Eine datierte Umsatzzeile hat keinen eindeutigen Betrag. Kein Import; bitte CSV verwenden.',
      );
    }
    const body = current.body.join(' ').replace(/\s+/g, ' ').trim();
    if (!body) {
      throw new Error('PDF: Umsatzbeschreibung fehlt. Bitte CSV verwenden.');
    }
    const parts = body.split(/\s*\|\s*|\s{2,}/);
    const payee = parts.length > 1 ? parts[0] : '';
    rows.push({
      date: current.date,
      valueDate: current.valueDate,
      amountCents: current.amount,
      payee,
      notes: parts.length > 1 ? parts.slice(1).join(' ') : body,
      iban: '',
      currency: 'EUR',
    });
  }
  for (const raw of text.split(/\r?\n|\f/)) {
    const line = raw.trim();
    if (
      !line ||
      /^(?:Seite\s+\d|Sparkasse|IBAN|Auftragskonto|Kontonummer|Buchungstag|Buchungsdatum|Datum\s|Wertstellung|Valuta|Umsatzübersicht|Umsatzuebersicht)/i.test(
        line,
      )
    ) {
      continue;
    }
    if (
      /^(?:Alter|Neuer|Anfangs|End|Konto|Zwischen)\s*(?:saldo|stand)|^Übertrag|^Uebertrag|^Summe/i.test(
        line,
      )
    ) {
      continue;
    }
    const start = line.match(
      /^(\d{1,2}\.\d{1,2}\.\d{2,4})(?:\s+(\d{1,2}\.\d{1,2}\.\d{2,4}))?\s+(.+)$/,
    );
    if (start) {
      finish();
      current = {
        date: bankDate(start[1]),
        ...(start[2] ? { valueDate: bankDate(start[2]) } : {}),
        body: [start[3]],
      };
    } else if (current) {
      current.body.push(line);
    }
    if (current && current.amount === undefined) {
      const last = current.body.at(-1) || '';
      const amount = last.match(
        /\s+([+-]?(?:\d{1,3}(?:\.\d{3})+|\d+),\d{2}(?:\s*[SH-])?)(?:\s*EUR|\s*€)?$/i,
      );
      if (amount) {
        current.amount = bankAmount(amount[1]);
        current.body[current.body.length - 1] = last
          .slice(0, amount.index)
          .trim();
      }
    }
  }
  finish();
  if (!rows.length || rows.length > 10000) {
    throw new Error(
      'PDF: Kein unterstütztes Umsatzlayout erkannt. Bitte CSV verwenden.',
    );
  }
  return { account: normalize(accountMatch[1]), format: 'pdf', rows, warnings };
}
export function fingerprint(account: string, row: BankRow): string {
  // Neither filename, upload date, export order nor export window is part of identity.
  return hash(
    JSON.stringify(
      row.reference
        ? [account, 'reference', row.reference.trim()]
        : [
            account,
            row.date,
            row.amountCents,
            normalize(row.payee),
            normalize(row.notes),
            normalize(row.iban),
            row.currency,
          ],
    ),
  );
}
export function fileDecisions(
  file: BankFile,
  existing: Transaction[],
  known: Map<string, string>,
): Decision[] {
  const occurrences = new Map<string, number>(),
    used = new Set<string>(),
    seenKeys = new Map<string, BankRow>();
  return file.rows.map(row => {
    const identity = fingerprint(file.account, row);
    const occurrence = row.reference ? 1 : (occurrences.get(identity) || 0) + 1;
    occurrences.set(identity, occurrence);
    const key = `ag-file:${identity}:${occurrence}`;
    const previous = seenKeys.get(key);
    if (previous) {
      if (
        previous.amountCents !== row.amountCents ||
        previous.date !== row.date
      ) {
        throw new Error(
          'Import: Dieselbe Bankreferenz enthält widersprüchliche Zeilen.',
        );
      }
      return {
        key,
        row,
        status: 'duplicate',
        candidates: [],
        reason: 'Identische Bankreferenz bereits in dieser Datei enthalten',
      };
    }
    seenKeys.set(key, row);
    const recorded = known.get(key);
    if (recorded) {
      used.add(recorded);
      return {
        key,
        row,
        status: 'duplicate',
        transactionId: recorded,
        candidates: [],
        reason: 'Bereits über einen Dateiupload erfasst',
      };
    }
    const base = existing.filter(
      transaction =>
        !used.has(transaction.id) &&
        transaction.amountCents === row.amountCents &&
        transaction.date === row.date,
    );
    const exact = base.filter(transaction => {
      const samePayee =
        !!normalize(row.payee) &&
        normalize(row.payee) === normalize(transaction.payee);
      const sameNotes =
        !!normalize(row.notes) &&
        normalize(row.notes) === normalize(transaction.notes);
      const sameIBAN =
        !!row.iban && normalize(row.iban) === normalize(transaction.iban);
      return (
        transaction.importedId === key || (sameNotes && (samePayee || sameIBAN))
      );
    });
    if (exact.length === 1) {
      used.add(exact[0].id);
      return {
        key,
        row,
        status: 'duplicate',
        transactionId: exact[0].id,
        candidates: [],
        reason: 'Identische Buchung bereits im Konto vorhanden',
      };
    }
    // Same-day/amount with differing text can be a changed export layout,
    // renamed Actual payee, or a genuine additional payment: never guess new.
    const candidates = existing.filter(
      transaction =>
        !used.has(transaction.id) &&
        transaction.amountCents === row.amountCents &&
        (transaction.date === row.date ||
          (file.format === 'pdf' &&
            Math.abs(Date.parse(transaction.date) - Date.parse(row.date)) <=
              7 * 86400000)),
    );
    const review = file.format === 'pdf' || candidates.length > 0;
    return {
      key,
      row,
      status: review ? 'review' : 'new',
      candidates: candidates.map(transaction => transaction.id),
      reason:
        file.format === 'pdf'
          ? 'PDF-Erkennung manuell prüfen'
          : review
            ? 'Ähnliche vorhandene Buchung: Zuordnung prüfen'
            : 'Neue Buchung',
    };
  });
}
