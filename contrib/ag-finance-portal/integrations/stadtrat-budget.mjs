// Only aggregate amounts and category labels cross the public API boundary.
export function toTransparencyBudget(summary) {
  if (
    !/piraten/i.test(summary.name || '') ||
    !/humanisten/i.test(summary.name || '')
  ) {
    throw new Error(
      'Das öffentliche Budget gehört nicht zu PIRATEN & Humanisten e.V.',
    );
  }
  if (
    summary.schemaVersion !== 1 ||
    !Number.isInteger(summary.year) ||
    !Array.isArray(summary.categories)
  ) {
    throw new Error('Unbekanntes Finanzportal-Format');
  }
  const amount = value => {
    if (!Number.isSafeInteger(value)) throw new Error('Ungültiger Centbetrag');
    return value / 100;
  };
  return {
    hinweis:
      'Jahresbudget von PIRATEN & Humanisten e.V.; ausschließlich aggregierte Summen, keine einzelnen Rechnungen oder Zahlungen.',
    stand: String(summary.asOf).slice(0, 10),
    anspruch_monat: amount(summary.monthlyCents),
    seit: `Januar ${summary.year}`,
    ausgezahlt: amount(summary.creditedCents),
    ausgegeben: amount(summary.spentCents),
    verfuegbar: amount(summary.availableCents),
    reserviert: amount(summary.reservedCents),
    text: `Virtuelles Jahreskonto ${summary.year}. Verfügbar: ${amount(summary.availableCents).toLocaleString('de-DE', { style: 'currency', currency: 'EUR' })}. Offene Belege reservieren zusätzlich Budget. Nicht ausgegebene Jahresmittel werden nicht ins Folgejahr übertragen.`,
    ausgaben: summary.categories.map(category => ({
      zweck: String(category.label),
      datum: `Kategoriesumme ${summary.year}`,
      betrag: amount(category.amountCents),
    })),
  };
}
export async function fetchTransparencyBudget(url, fetcher = fetch) {
  const address = new URL(url);
  if (
    address.protocol !== 'https:' &&
    !['127.0.0.1', 'localhost'].includes(address.hostname)
  ) {
    throw new Error('Finanzportal benötigt HTTPS');
  }
  const response = await fetcher(address, {
    credentials: 'omit',
    signal: AbortSignal.timeout(10000),
    headers: { Accept: 'application/json' },
  });
  if (!response.ok) {
    throw new Error(`Finanzportal nicht verfügbar (${response.status})`);
  }
  return toTransparencyBudget(await response.json());
}
