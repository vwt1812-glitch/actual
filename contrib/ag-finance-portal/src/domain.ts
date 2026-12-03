export type User = {
  id: string;
  name: string;
  role: 'admin' | 'member';
  defaultFund: string;
};
export type Fields = {
  amountCents?: number;
  payee?: string;
  date?: string;
  invoice?: string;
  iban?: string;
};
export type Transaction = Fields & {
  id: string;
  amountCents: number;
  date: string;
  notes?: string;
  account?: string;
  importedId?: string;
};
export type Assignment = {
  responsible: string;
  fund: string;
  costTag: string;
  kind: 'group' | 'personal' | 'shared' | 'general';
  eligible: boolean;
};
export type Config = {
  funds: {
    key: string;
    name: string;
    monthlyCents: number;
    categoryId?: string;
  }[];
  grantMonthlyCents: number;
  sharedWeights: [string, number][];
  costTags: { tag: string; label: string; status: string }[];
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
      const samePayee =
        !!fields.payee && normalize(fields.payee) === normalize(t.payee);
      if (samePayee) {
        score += 20;
        reasons.push('Empfänger');
      }
      const days = fields.date
        ? Math.abs(Date.parse(t.date) - Date.parse(fields.date)) / 86400000
        : Infinity;
      if (days <= 7) {
        score += 10;
        reasons.push('Datum');
      }
      const invoice =
        !!fields.invoice &&
        normalize(fields.invoice).length >= 4 &&
        normalize(t.notes).includes(normalize(fields.invoice));
      if (invoice) {
        score += 20;
        reasons.push('Rechnungsnummer');
      }
      const iban =
        !!fields.iban && normalize(fields.iban) === normalize(t.iban);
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
export function validateFields(input: Fields): Fields {
  const result: Fields = {};
  if (input.amountCents !== undefined) {
    if (cents(input.amountCents) < 0) {
      throw new Error('Betrag muss positiv sein');
    }
    result.amountCents = input.amountCents;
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
  return result;
}
export function extractFields(text: string): Fields {
  const amounts = [
    ...text.matchAll(
      /(?:EUR|€|Gesamt|Brutto|Endbetrag)[\s:]*([0-9.]+,[0-9]{2})/gi,
    ),
  ].map(m =>
    Math.round(Number(m[1].replaceAll('.', '').replace(',', '.')) * 100),
  );
  const date = text.match(/\b(\d{2})\.(\d{2})\.(\d{4})\b/);
  const invoice = text.match(
    /(?:Rechnungsnummer|Rechnung(?:s?-?Nr\.?))\s*[:#]?\s*([\w/-]+)/i,
  )?.[1];
  const iban = text
    .match(/\b[A-Z]{2}\d{2}(?:[ ]?[A-Z0-9]){11,30}\b/)?.[0]
    .replaceAll(' ', '');
  return {
    ...(amounts.length ? { amountCents: Math.max(...amounts) } : {}),
    ...(date ? { date: `${date[3]}-${date[2]}-${date[1]}` } : {}),
    ...(invoice ? { invoice } : {}),
    ...(iban ? { iban } : {}),
  };
}
