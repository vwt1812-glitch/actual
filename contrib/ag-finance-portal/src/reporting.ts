import type { Config } from './domain.ts';
import { validateBudgetYear } from './ledger.ts';
import type { Store } from './store.ts';

const html = (value: unknown) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    character =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        character
      ]!,
  );
const euros = (value: number) =>
  new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' }).format(
    value / 100,
  );
export function annualReport(store: Store, config: Config, year: number) {
  const accounts = store.accounts(year);
  const allLinks = store.links();
  const allTransactions = store.transactions();
  const bank = store.bankAccount();
  const bankOpeningCents =
    bank.openingCents === null
      ? null
      : bank.openingCents +
        allTransactions
          .filter(transaction => transaction.date < `${year}-01-01`)
          .reduce((sum, transaction) => sum + transaction.amountCents, 0);
  const bankClosingCents =
    bank.openingCents === null
      ? null
      : bank.openingCents +
        allTransactions
          .filter(transaction => transaction.date <= `${year}-12-31`)
          .reduce((sum, transaction) => sum + transaction.amountCents, 0);
  const users = store.users();
  const yearTransactions = new Set(
    allTransactions
      .filter(transaction => transaction.date.startsWith(`${year}-`))
      .map(transaction => transaction.id),
  );
  const refundDocuments = new Set(
    store
      .depositRefunds()
      .filter(
        r =>
          r.date.startsWith(`${year}-`) ||
          r.parts.some(p => p.portions.some(v => v.year === year)),
      )
      .flatMap(r => r.parts.map(p => p.documentId)),
  );
  for (const refund of store
    .overpaymentRefunds()
    .filter(r => r.sourceYear === year || r.date.startsWith(`${year}-`))) {
    for (const id of refund.documents) refundDocuments.add(id);
  }
  const documents = store
    .documents(false)
    .filter(
      doc =>
        refundDocuments.has(doc.id) ||
        (doc.assignment?.budgetYear ??
          Number((doc.fields.date || `${year}-01-01`).slice(0, 4))) === year ||
        allLinks.some(
          link =>
            link.document === doc.id &&
            yearTransactions.has(link.transactionId),
        ),
    );
  const transactions = store.report(year);
  const effective = new Map<string, Set<string>>();
  for (const transaction of transactions) {
    for (const doc of transaction.documents) {
      const names = effective.get(doc.id) || new Set<string>();
      for (const [fund, amount] of Object.entries(doc.fundAllocations || {})) {
        if (amount > 0) {
          names.add(
            config.funds.find(account => account.key === fund)?.name ||
              'Noch zuzuordnen',
          );
        }
      }
      effective.set(doc.id, names);
    }
  }
  const files = documents.map(doc => ({
    id: doc.id,
    path: `belege/${doc.id}.${doc.mime === 'application/pdf' ? 'pdf' : doc.mime === 'image/png' ? 'png' : 'jpg'}`,
  }));
  return {
    schemaVersion: 1,
    year,
    generatedAt: new Date().toISOString(),
    status: 'Entwurf zur Prüfung',
    notes: [
      'Zuordnungen ohne Rechnung verwenden externe Vertrags- und Abrechnungsreferenzen. Originalnachweise sind separat vorzuhalten und nicht im Archiv enthalten. Budgetbelastung bedeutet keine Freigabe der Förderfähigkeit.',
      ...(config.costGuideNotice ? [config.costGuideNotice] : []),
      'Kein Guthabenübertrag ins Folgejahr. Rückzahlungsvorschläge sind anhand des Bescheids und der gültigen Positivliste zu prüfen.',
      'Bankbuchungsdatum und Fördermonat bleiben getrennt. Ungeklärte und nicht förderfähige Umsätze bleiben enthalten.',
      'Bei fehlenden Belegen, unvollständiger Zuordnung oder ungeprüfter Förderfähigkeit ist dies kein abschließender Verwendungsnachweis.',
    ],
    costCategories: config.costTags,
    accounts,
    bankAccount: {
      openingCents: bankOpeningCents,
      closingCents: bankClosingCents,
      lastBookingDate:
        allTransactions
          .filter(transaction => transaction.date <= `${year}-12-31`)
          .map(transaction => transaction.date)
          .sort()
          .at(-1) || null,
      source: bank.source,
    },
    fundingCheck: store.fundingCheck(year),
    grants: store
      .financing()
      .periods.filter(period =>
        period.months.some(month => month.startsWith(`${year}-`)),
      ),
    repayments: store.repayments().filter(row => row.year === year),
    overpaymentRefunds: store
      .overpaymentRefunds()
      .filter(r => r.sourceYear === year || r.date.startsWith(`${year}-`)),
    depositRefunds: store
      .depositRefunds()
      .filter(
        r =>
          r.date.startsWith(`${year}-`) ||
          r.parts.some(p => p.portions.some(v => v.year === year)),
      ),
    depositClaims: store
      .depositClaims()
      .filter(c => documents.some(d => d.id === c.documentId)),
    transactions,
    directExpenses: store
      .directExpenses()
      .filter(row => row.date.startsWith(`${year}-`)),
    documents: documents.map(doc => ({
      ...doc,
      uploaderName:
        users.find(user => user.id === doc.owner)?.name || doc.owner,
      responsibleName:
        users.find(user => user.id === doc.assignment?.responsible)?.name ||
        'Noch zuzuordnen',
      text: undefined,
      original: files.find(file => file.id === doc.id)!.path,
      effectiveFunds:
        [...(effective.get(doc.id) || [])].join(', ') ||
        (doc.assignment?.kind === 'shared'
          ? 'Gemeinsam 2:1:1:1'
          : config.funds.find(fund => fund.key === doc.assignment?.fund)
              ?.name || 'Noch zuzuordnen'),
      links: allLinks
        .filter(link => link.document === doc.id)
        .map(link => ({
          ...link,
          date: allTransactions.find(
            transaction => transaction.id === link.transactionId,
          )?.date,
          payee: allTransactions.find(
            transaction => transaction.id === link.transactionId,
          )?.payee,
        })),
    })),
    files,
  };
}
export function reportHTML(report: ReturnType<typeof annualReport>) {
  const row = (cells: unknown[]) =>
    `<tr>${cells.map(cell => `<td>${html(cell)}</td>`).join('')}</tr>`;
  const directHTML = `<h2>Budgetzuordnungen ohne Rechnung: externe Nachweise und ausstehende Belege</h2><p>${report.directExpenses.length} Zuordnungen mit offener Nachweis- und Förderprüfung. Die referenzierten Originale sind extern vorzuhalten; keine Ersatzrechnung wurde erzeugt.</p><table><tr><th>Buchung</th><th>Betrag</th><th>Leistungsmonat / Art</th><th>Gruppierung / Kategorie</th><th>Grundlage</th><th>Abrechnungs- oder Tätigkeitsnachweis</th></tr>${report.directExpenses.map(expense => row([`${expense.date} · ${expense.payee}`, euros(expense.amountCents), `${expense.period} · ${expense.basis.kind === 'pending' ? 'Beleg folgt - Kostenart und Nachweis offen' : expense.basis.kind === 'payroll' ? 'Personalzahlung' : 'Aufwandsentschädigung – Zulässigkeit ungeklärt'}`, `${report.costCategories.find(tag => tag.tag === expense.costTag)?.label || expense.costTag || 'Kostenart fehlt'} · ${report.accounts.accounts.find(fund => fund.key === expense.fund)?.name || expense.fund}`, `${expense.basis.label} · ${expense.basis.reference}`, `${expense.evidence}${expense.unchanged ? ' · Angaben gegenüber letzter Abrechnung unverändert bestätigt' : ''}`])).join('')}</table>`;
  const depositHTML = `<h2>Pfandrückzahlungen</h2><table><tr><th>Beleg</th><th>Enthaltenes Pfand</th><th>Zurueckgezahlt</th><th>Noch offen</th></tr>${report.depositClaims.map(c => row([c.name, euros(c.depositCents), euros(c.refundedCents), euros(c.outstandingCents)])).join('')}</table><p>Originalrechnungen bleiben unverändert. Tatsächliche Rückzahlungen vermindern die Ausgabe im ursprünglichen Budgetjahr; sie sind kein neuer Stadtzuschuss.</p><table><tr><th>Zahlungseingang</th><th>Beleg</th><th>Rückzahlung</th><th>Ursprüngliches Budgetjahr / Gruppierung</th></tr>${report.depositRefunds.flatMap(refund => refund.parts.map(part => row([`${refund.date} · ${refund.payee}`, report.documents.find(d => d.id === part.documentId)?.name || part.documentId, euros(part.amountCents), part.portions.map(p => `${p.year} · ${report.accounts.accounts.find(a => a.key === p.fund)?.name || p.fund}: ${euros(p.amountCents)}`).join('; ')]))).join('')}</table>`;
  const overpaymentHTML = `<h2>Rueckzahlungen von Ueberzahlungen</h2><table><tr><th>Zahlungseingang</th><th>Urspruengliche Auszahlung</th><th>Ausgeglichen</th><th>Grund</th></tr>${report.overpaymentRefunds.map(r => row([`${r.date} · ${r.payee}`, `${r.sourceDate} · ${euros(-r.sourceAmountCents)}`, euros(r.amountCents), r.reason])).join('')}</table>`;
  return `<!doctype html><html lang="de"><meta charset="utf-8"><title>AG Jahresbericht ${report.year}</title><style>body{font:15px/1.5 system-ui;max-width:1100px;margin:40px auto;padding:16px;color:#17212b}table{border-collapse:collapse;width:100%;margin:24px 0}td,th{border:1px solid #87939e;padding:8px;text-align:left;overflow-wrap:anywhere}h2{margin-top:40px}@media print{body{margin:0}tr{break-inside:avoid}h2{break-after:avoid}}a{color:inherit}</style><h1>Bunte AG · Jahresbericht ${report.year}</h1><p>${html(report.status)} · ${html(report.generatedAt)}</p>${report.notes.map(note => `<p>${html(note)}</p>`).join('')}<h2>Gesamtkonto</h2><p>Anfangsstand im Berichtsjahr: ${report.bankAccount.openingCents === null ? html('Nicht bestätigt') : html(euros(report.bankAccount.openingCents))} · Kontostand zum letzten importierten Buchungstag (${html(report.bankAccount.lastBookingDate)}): ${report.bankAccount.closingCents === null ? html('Nicht bestätigt') : html(euros(report.bankAccount.closingCents))}</p><h2>Virtuelle Konten und Jahresabschluss</h2><table><tr><th>Budget</th><th>Anfang</th><th>Zuschüsse</th><th>Bezahlt</th><th>Offene Belege</th><th>Endkontostand</th><th>Rückzahlungsvorschlag</th></tr>${report.accounts.accounts.map(account => row([account.name, euros(0), euros(account.creditedCents), euros(account.spentCents), euros(account.reservedCents), euros(account.balanceCents), euros(account.repaymentOutstandingCents)])).join('')}</table><h2>Zuschusszeiträume</h2><table><tr><th>Förderzeitraum</th><th>Erwartet</th><th>Bestätigt</th><th>Noch nicht zugeordnet</th></tr>${report.grants.map(period => row([`${period.from} – ${period.through}`, euros(period.expectedCents), euros(period.receivedCents), euros(period.remainingCents)])).join('')}</table><h2>Tatsächliche Bankumsätze und Belegabgleich</h2><table><tr><th>Datum</th><th>Empfänger / Zahler</th><th>Betrag</th><th>Verwendungszweck</th><th>Prüfung</th></tr>${report.transactions.map(record => row([record.transaction.date, record.transaction.payee, euros(record.transaction.amountCents), record.transaction.notes, record.directExpense?.basis.kind === 'pending' ? 'Budget zugeordnet; Rechnung und Kostenart fehlen' : record.directExpense ? 'Ohne Rechnung; externe Nachweise und Förderfähigkeit prüfen' : record.missingReceipt ? 'Belegsumme unvollständig' : record.missingAssignment ? 'Zuordnung fehlt' : 'Prüfstand vollständig'])).join('')}</table><h2>Rechnungen, Verantwortliche und Kostenarten</h2><table><tr><th>Original</th><th>Datum / Nummer</th><th>Rechnungsbetrag</th><th>Hochladende Person</th><th>Verantwortlich</th><th>Kostenträger</th><th>Positivlisten-Kategorie</th><th>Verknüpfungen / Prüfstatus</th></tr>${report.documents.map(doc => `<tr><td><a href="${html(doc.original)}">${html(doc.name)}</a></td><td>${html(doc.fields.date)} · ${html(doc.fields.invoiceItems ? doc.fields.invoiceItems.map(item => `${item.invoice}: ${item.amountCents === undefined ? 'Betrag fehlt' : euros(item.amountCents)} (Seiten ${item.pages.join(', ')})`).join('; ') : doc.fields.invoice)}</td><td>${html(euros(doc.fields.amountCents || 0))}</td><td>${html(doc.uploaderName)}</td><td>${html(doc.responsibleName)}</td><td>${html(doc.effectiveFunds)}</td><td>${html(report.costCategories.find(tag => tag.tag === doc.assignment?.costTag)?.label || 'Fehlt')}</td><td>${html(doc.links.map(link => `${link.transactionId}: ${euros(link.amount)}`).join('; '))} · ${html(doc.error || doc.state)}</td></tr>`).join('')}</table>${directHTML}${depositHTML}${overpaymentHTML}<h2>Offene Prüfpunkte</h2><p>${report.accounts.reconciliation.filter(row => !row.complete && !row.isRepayment).length} unvollständig belegte Auszahlungen; ${report.accounts.missingAssignments.length} Belege ohne Zuordnung; ${report.accounts.blockedDocuments.length} gesperrte Budgetzuordnungen.</p><p>Die Originalbelege liegen im Unterverzeichnis belege. Bericht drucken: Druckfunktion des Browsers verwenden.</p></html>`;
}
function crc32(data: Buffer) {
  let value = 0xffffffff;
  for (const byte of data) {
    value ^= byte;
    for (let bit = 0; bit < 8; bit++) {
      value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0);
    }
  }
  return (value ^ 0xffffffff) >>> 0;
}
export function* reportArchive(
  store: Store,
  report: ReturnType<typeof annualReport>,
) {
  let offset = 0;
  const central: Buffer[] = [];
  const entries = [
    { name: 'Jahresbericht.html', data: () => Buffer.from(reportHTML(report)) },
    {
      name: 'Jahresbericht.json',
      data: () => Buffer.from(JSON.stringify(report, null, 2)),
    },
    ...report.files.map(file => ({
      name: file.path,
      data: () => store.blob(file.id),
    })),
  ];
  if (entries.length > 65535) {
    throw new Error('Bericht enthält zu viele Dateien');
  }
  for (const entry of entries) {
    const data = entry.data(),
      name = Buffer.from(entry.name),
      crc = crc32(data);
    if (offset + data.length > 0xffffffff) {
      throw new Error('Bericht überschreitet das ZIP-Größenlimit');
    }
    const header = Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50, 0);
    header.writeUInt16LE(20, 4);
    header.writeUInt16LE(0x0800, 6);
    header.writeUInt16LE(33, 12);
    header.writeUInt32LE(crc, 14);
    header.writeUInt32LE(data.length, 18);
    header.writeUInt32LE(data.length, 22);
    header.writeUInt16LE(name.length, 26);
    const directory = Buffer.alloc(46);
    directory.writeUInt32LE(0x02014b50, 0);
    directory.writeUInt16LE(20, 4);
    directory.writeUInt16LE(20, 6);
    directory.writeUInt16LE(0x0800, 8);
    directory.writeUInt16LE(33, 14);
    directory.writeUInt32LE(crc, 16);
    directory.writeUInt32LE(data.length, 20);
    directory.writeUInt32LE(data.length, 24);
    directory.writeUInt16LE(name.length, 28);
    directory.writeUInt32LE(offset, 42);
    central.push(directory, name);
    offset += header.length + name.length + data.length;
    yield header;
    yield name;
    yield data;
  }
  const size = central.reduce((sum, buffer) => sum + buffer.length, 0);
  for (const part of central) yield part;
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(size, 12);
  end.writeUInt32LE(offset, 16);
  yield end;
}
export function publicBudget(store: Store, config: Config, year: number) {
  validateBudgetYear(year);
  if (!config.publicSummary) throw new Error('Nur nach Freigabe verfügbar');
  const account = store
    .accounts(year)
    .accounts.find(fund => fund.key === config.publicSummary!.fund);
  if (!account) throw new Error('Finanzierung: Öffentliches Budget fehlt');
  return {
    schemaVersion: 1,
    year,
    name: account.name,
    monthlyCents: account.monthlyCents,
    creditedCents: account.creditedCents,
    spentCents: account.spentCents,
    reservedCents: account.reservedCents,
    availableCents: account.availableCents,
    balanceCents: account.balanceCents,
    categories: Object.entries(account.categories)
      .filter(([, amount]) => amount > 0)
      .map(([tag, amountCents]) => ({
        label:
          config.costTags.find(category => category.tag === tag)?.label ||
          'Noch zu prüfen',
        amountCents,
      })),
    asOf: new Date().toISOString(),
  };
}
