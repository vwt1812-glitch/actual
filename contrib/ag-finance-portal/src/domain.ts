import { invoiceFields } from './extraction.ts';

export function sameTransaction(
  a: Transaction | undefined,
  b: Transaction | undefined,
) {
  if (!a || !b) return false;
  return (
    JSON.stringify({ ...a, statementOrder: undefined }) ===
    JSON.stringify({ ...b, statementOrder: undefined })
  );
}

export type User = {
  id: string;
  name: string;
  role: 'admin' | 'member' | 'calendar';
  defaultFund: string;
  mustChangePassword?: boolean;
};
export type Fields = {
  amountCents?: number;
  depositCents?: number;
  payee?: string;
  date?: string;
  invoice?: string;
  iban?: string;
  invoiceItems?: InvoiceItem[];
};
export type InvoiceItem = {
  invoice: string;
  amountCents?: number;
  date?: string;
  payee?: string;
  iban?: string;
  pages: number[];
};
export type Transaction = Fields & {
  id: string;
  amountCents: number;
  date: string;
  notes?: string;
  account?: string;
  importedId?: string;
  valueDate?: string;
  // Display-only rank from the latest confirmed statement; never part of identity.
  statementOrder?: number;
};
export type Assignment = {
  responsible: string;
  fund: string;
  costTag: string;
  kind: 'group' | 'personal' | 'shared' | 'general';
  eligible: boolean;
  budgetYear?: number;
};
export type Config = {
  calendarCoManagers?: string[][];
  testMode?: boolean;
  publicSummary?: { fund: string; origin: string };
  costGuide?: 'city-2014';
  costGuideNotice?: string;
  funds: {
    key: string;
    name: string;
    monthlyCents: number;
    categoryId?: string;
  }[];
  grantMonthlyCents: number;
  grantPeriods?: { key: string; from: string; through: string }[];
  grantRecurringFrom?: string;
  bankFees?: { fund: string; costTag: string };
  sharedWeights: [string, number][];
  costTags: {
    tag: string;
    label: string;
    status: string;
    selectable?: boolean;
    approval?: 'yes' | 'restricted';
    note?: string;
  }[];
  actual?: {
    serverURL: string;
    budgetId: string;
    accountId: string;
    passwordFile: string;
    tokenFile?: string;
    startDate: string;
    bankSync: boolean;
    statementAccount?: string;
  };
};
export function normalize(value = ''): string {
  return value
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '');
}
export function cents(value: unknown): number {
  if (
    typeof value !== 'number' ||
    !Number.isSafeInteger(value) ||
    Math.abs(value) > 1_000_000_000
  ) {
    throw new Error('Ungültiger Centbetrag');
  }
  return value;
}
export function validateConfig(config: Config): Config {
  const coManagers = config.calendarCoManagers;
  if (
    coManagers !== undefined &&
    (!Array.isArray(coManagers) ||
      coManagers.length > 20 ||
      coManagers.some(
        group =>
          !Array.isArray(group) ||
          group.length < 2 ||
          group.length > 20 ||
          group.some(
            id => typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,80}$/.test(id),
          ),
      ) ||
      new Set(coManagers.flat()).size !== coManagers.flat().length)
  ) {
    throw new Error(
      'Kontokonfiguration der gemeinsamen Mitarbeiterverwaltung prüfen',
    );
  }
  if (config.testMode && config.actual) {
    throw new Error('Finanztest darf keine Actual-Verbindung enthalten');
  }
  if (
    config.publicSummary &&
    (!config.funds.some(fund => fund.key === config.publicSummary?.fund) ||
      !/^https:\/\//.test(config.publicSummary.origin) ||
      new URL(config.publicSummary.origin).origin !==
        config.publicSummary.origin)
  ) {
    throw new Error('Finanzierung: Öffentliche Summenfreigabe prüfen');
  }
  const months = new Set<string>();
  const keys = new Set<string>();
  for (const period of config.grantPeriods || []) {
    if (!period.key || keys.has(period.key)) {
      throw new Error('Finanzierungszeitraum prüfen');
    }
    keys.add(period.key);
    for (const month of grantMonths(period.from, period.through)) {
      if (months.has(month)) {
        throw new Error('Finanzierungszeiträume überschneiden sich');
      }
      months.add(month);
    }
  }
  const recurringFrom = config.grantRecurringFrom;
  if (recurringFrom) {
    grantMonths(recurringFrom, recurringFrom);
    if (
      (config.grantPeriods || []).some(
        period =>
          period.key.startsWith('recurring:') ||
          (period.through >= recurringFrom && period.from !== period.through),
      )
    ) {
      throw new Error(
        'Finanzierungszeiträume überschneiden sich mit den monatlichen Zuschüssen',
      );
    }
  }
  if (
    config.bankFees &&
    (config.bankFees.fund !== config.funds[4]?.key ||
      !config.costTags.some(t => t.tag === config.bankFees?.costTag))
  ) {
    throw new Error('Finanzierung der Bankgebühren prüfen');
  }
  if (
    config.funds.length !== 5 ||
    new Set(config.funds.map(f => f.key)).size !== 5 ||
    config.funds.reduce((s, f) => s + cents(f.monthlyCents), 0) !==
      cents(config.grantMonthlyCents)
  ) {
    throw new Error('Finanzierungsmodell prüfen');
  }
  if (
    config.sharedWeights.length !== 4 ||
    config.sharedWeights.some(
      ([key, weight]) =>
        !config.funds.some(f => f.key === key) ||
        !Number.isSafeInteger(weight) ||
        weight < 1,
    )
  ) {
    throw new Error('Gemeinschaftsanteile prüfen');
  }
  return config;
}
export function grantMonths(from: string, through: string): string[] {
  const valid = (month: string) => /^20\d{2}-(0[1-9]|1[0-2])$/.test(month);
  if (!valid(from) || !valid(through) || through < from) {
    throw new Error('Finanzierungszeitraum prüfen');
  }
  const months: string[] = [];
  for (let month = from; month <= through;) {
    months.push(month);
    if (months.length > 120) {
      throw new Error('Finanzierungszeitraum ist zu lang');
    }
    const [year, value] = month.split('-').map(Number);
    month =
      value === 12
        ? `${year + 1}-01`
        : `${year}-${String(value + 1).padStart(2, '0')}`;
  }
  return months;
}
export function grantCalendarMonth(now: Date): string {
  const parts = new Intl.DateTimeFormat('en', {
    timeZone: 'Europe/Berlin',
    year: 'numeric',
    month: '2-digit',
  }).formatToParts(now);
  return `${parts.find(part => part.type === 'year')?.value}-${parts.find(part => part.type === 'month')?.value}`;
}
export function grantSchedule(config: Config, now = new Date()) {
  const periods = [...(config.grantPeriods || [])];
  const from = config.grantRecurringFrom;
  if (!from) return periods;
  // Show the following funding month for advance payments. Payment dates and
  // Actual's cash ledger remain unchanged, including across the year boundary.
  const [currentYear, currentMonth] = grantCalendarMonth(now)
    .split('-')
    .map(Number);
  const through =
    currentMonth === 12
      ? `${currentYear + 1}-01`
      : `${currentYear}-${String(currentMonth + 1).padStart(2, '0')}`;
  grantMonths(from, from);
  grantMonths(through, through);
  for (let month = from; month <= through;) {
    // Keep an existing explicit single-month key (and any confirmed payment).
    if (
      !periods.some(period => period.from === month && period.through === month)
    ) {
      periods.push({ key: `recurring:${month}`, from: month, through: month });
    }
    const [year, value] = month.split('-').map(Number);
    month =
      value === 12
        ? `${year + 1}-01`
        : `${year}-${String(value + 1).padStart(2, '0')}`;
  }
  return periods.sort((a, b) => a.from.localeCompare(b.from));
}
export function isBankFee(transaction: Transaction): boolean {
  if (transaction.amountCents >= 0) return false;
  // Only explicit banking terms; a vendor's invoice/handling fee is not enough.
  const text = `${transaction.payee || ''} ${transaction.notes || ''}`
    .normalize('NFKC')
    .toLowerCase();
  return (
    /\b(kontoführungsgebühr\w*|kontofuehrungsgebuehr\w*|kontoführung\w*|kontofuehrung\w*|kontopreis\w*|kontoentgelt\w*|bankgebühr\w*|bankgebuehr\w*|entgeltabrechnung|entgeltabschluss)\b/u.test(
      text,
    ) ||
    (/sparkasse/i.test(transaction.payee || '') &&
      /\b(entgelt|gebühren|gebuehren)\b/u.test(text))
  );
}
export function splitShared(
  amount: number,
  weights: [string, number][],
): Record<string, number> {
  cents(amount);
  if (amount < 0) throw new Error('Negativer Ausgabenbetrag');
  const total = weights.reduce((s, [, w]) => s + w, 0);
  const rows = weights.map(([key, weight], order) => ({
    key,
    order,
    value: Math.floor((amount * weight) / total),
    remainder: (amount * weight) % total,
  }));
  const missing = amount - rows.reduce((s, r) => s + r.value, 0);
  rows.sort((a, b) => b.remainder - a.remainder || a.order - b.order);
  for (let i = 0; i < missing; i++) rows[i].value++;
  rows.sort((a, b) => a.order - b.order);
  return Object.fromEntries(rows.map(r => [r.key, r.value]));
}
export function candidates(fields: Fields, transactions: Transaction[]) {
  const ranked = transactions
    .filter(
      t =>
        fields.amountCents !== undefined &&
        t.amountCents === -fields.amountCents,
    )
    .map(t => {
      let score = 45;
      const reasons = ['Centbetrag'];
      const samePayee = [
        fields.payee,
        ...(fields.invoiceItems || []).map(item => item.payee),
      ]
        .filter(Boolean)
        .some(
          payee =>
            normalize(payee) === normalize(t.payee) ||
            recipientWords(payee!).some(word =>
              recipientWords(`${t.payee || ''} ${t.notes || ''}`).includes(
                word,
              ),
            ),
        );
      if (samePayee) {
        score += 20;
        reasons.push('Empfänger');
      }
      const days = Math.min(
        ...[fields.date, ...(fields.invoiceItems || []).map(item => item.date)]
          .filter(Boolean)
          .map(
            date => Math.abs(Date.parse(t.date) - Date.parse(date!)) / 86400000,
          ),
      );
      if (days <= 7) {
        score += 10;
        reasons.push('Datum');
      } else if (days <= 31) {
        score += 5;
        reasons.push('Datum innerhalb eines Monats');
      }
      const invoice = [
        fields.invoice,
        ...(fields.invoiceItems || []).map(item => item.invoice),
      ]
        .filter(Boolean)
        .some(
          reference =>
            normalize(reference).length >= 4 &&
            normalize(t.notes).includes(normalize(reference)),
        );
      if (invoice) {
        score += 20;
        reasons.push('Rechnungsnummer');
      }
      const iban = [
        fields.iban,
        ...(fields.invoiceItems || []).map(item => item.iban),
      ]
        .filter(Boolean)
        .some(value => normalize(value) === normalize(t.iban));
      if (iban) {
        score += 15;
        reasons.push('IBAN');
      }
      return { transactionId: t.id, score, reasons };
    })
    .sort(
      (a, b) =>
        b.score - a.score || a.transactionId.localeCompare(b.transactionId),
    );
  // Exact amount alone never confirms; even near-equal candidates require review.
  const automatic =
    ranked.length > 0 &&
    ranked[0].score >= 90 &&
    (ranked.length === 1 || ranked[0].score - ranked[1].score >= 20);
  return {
    ranked,
    automatic,
    suggestedId: automatic ? ranked[0].transactionId : null,
  };
}
export function batchCandidates(
  invoices: Fields[],
  transactions: Transaction[],
) {
  const missingCount = invoices.filter(
    fields =>
      !Number.isSafeInteger(fields.amountCents) ||
      (fields.amountCents || 0) <= 0,
  ).length;
  const totalCents = invoices.reduce(
    (sum, fields) =>
      sum +
      (Number.isSafeInteger(fields.amountCents) && fields.amountCents! > 0
        ? fields.amountCents!
        : 0),
    0,
  );
  if (!invoices.length || missingCount || !Number.isSafeInteger(totalCents)) {
    return {
      totalCents,
      missingCount,
      ranked: [] as {
        transactionId: string;
        score: number;
        reasons: string[];
      }[],
    };
  }
  const payments = new Map(
    transactions.map(transaction => [transaction.id, transaction]),
  );
  const ranked = candidates({ amountCents: totalCents }, transactions)
    .ranked.map(match => {
      // Each invoice contributes equally. Repeated evidence never accumulates an
      // arbitrarily high score just because more invoices were selected.
      const evidence = invoices.map(
        fields =>
          candidates({ ...fields, amountCents: totalCents }, [
            payments.get(match.transactionId)!,
          ]).ranked[0],
      );
      const counts = new Map<string, number>();
      for (const invoice of evidence) {
        for (const reason of invoice.reasons.filter(
          reason => reason !== 'Centbetrag',
        )) {
          counts.set(reason, (counts.get(reason) || 0) + 1);
        }
      }
      return {
        transactionId: match.transactionId,
        score: Math.round(
          evidence.reduce((sum, invoice) => sum + invoice.score, 0) /
            invoices.length,
        ),
        reasons: [
          'Centgenaue Belegsumme',
          ...Array.from(
            counts,
            ([reason, count]) => `${reason} (${count}/${invoices.length})`,
          ),
        ],
      };
    })
    .sort(
      (a, b) =>
        b.score - a.score || a.transactionId.localeCompare(b.transactionId),
    );
  return { totalCents, missingCount, ranked };
}
function recipientWords(value: string) {
  const stop = new Set([
    'gmbh',
    'limited',
    'ltd',
    'sarl',
    'inc',
    'company',
    'europe',
    'deutschland',
    'niederlassung',
    'payments',
    'sitz',
  ]);
  return (value.toLowerCase().match(/[\p{L}\p{N}]+/gu) || [])
    .map(normalize)
    .map(word =>
      word.replace(/ae/g, 'a').replace(/oe/g, 'o').replace(/ue/g, 'u'),
    )
    .filter(word => word.length >= 4 && !stop.has(word));
}
export function validateFields(input: Fields): Fields {
  const result: Fields = {};
  if (input.amountCents !== undefined) {
    if (cents(input.amountCents) < 0) {
      throw new Error('Betrag muss positiv sein');
    }
    result.amountCents = input.amountCents;
  }
  if (input.depositCents !== undefined) {
    if (
      cents(input.depositCents) < 0 ||
      input.amountCents === undefined ||
      input.depositCents > input.amountCents
    ) {
      throw new Error(
        'Pfand muss zwischen null und dem Rechnungsbetrag liegen',
      );
    }
    result.depositCents = input.depositCents;
  }
  for (const key of ['payee', 'date', 'invoice', 'iban'] as const) {
    if (input[key] !== undefined) {
      if (typeof input[key] !== 'string' || input[key].length > 250) {
        throw new Error('Ungültiges Belegfeld');
      }
      result[key] = input[key];
    }
  }
  if (
    result.date &&
    (!/^\d{4}-\d{2}-\d{2}$/.test(result.date) ||
      !Number.isFinite(Date.parse(result.date)) ||
      new Date(result.date).toISOString().slice(0, 10) !== result.date)
  ) {
    throw new Error('Datum prüfen');
  }
  if (input.invoiceItems !== undefined) {
    if (
      !Array.isArray(input.invoiceItems) ||
      input.invoiceItems.length < 2 ||
      input.invoiceItems.length > 20
    ) {
      throw new Error('Beleg: Anzahl der enthaltenen Rechnungen prüfen');
    }
    result.invoiceItems = input.invoiceItems.map(item => {
      if (
        !item ||
        typeof item.invoice !== 'string' ||
        !item.invoice.trim() ||
        !Array.isArray(item.pages) ||
        !item.pages.length ||
        item.pages.length > 20 ||
        item.pages.some(
          page => !Number.isSafeInteger(page) || page < 1 || page > 20,
        ) ||
        new Set(item.pages).size !== item.pages.length
      ) {
        throw new Error('Beleg: Rechnungsnummer und Seiten prüfen');
      }
      const fields = validateFields({
        invoice: item.invoice,
        amountCents: item.amountCents,
        date: item.date,
        payee: item.payee,
        iban: item.iban,
      });
      return { ...fields, invoice: item.invoice, pages: [...item.pages] };
    });
    const pages = result.invoiceItems.flatMap(item => item.pages);
    if (new Set(pages).size !== pages.length) {
      throw new Error(
        'Beleg: Eine Seite darf nicht mehreren Rechnungen zugeordnet sein',
      );
    }
    if (result.invoiceItems.every(item => item.amountCents !== undefined)) {
      const total = cents(
        result.invoiceItems.reduce((sum, item) => sum + item.amountCents!, 0),
      );
      if (result.amountCents !== total) {
        throw new Error(
          'Betrag: Gesamtsumme muss den enthaltenen Rechnungen entsprechen',
        );
      }
    } else if (result.amountCents !== undefined) {
      throw new Error(
        'Betrag: Erst alle enthaltenen Rechnungsbeträge ergänzen',
      );
    }
  }
  return result;
}
export function extractFields(text: string): Fields {
  return invoiceFields(text);
}
