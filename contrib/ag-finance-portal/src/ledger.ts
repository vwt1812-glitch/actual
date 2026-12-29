import type { DepositRefund } from './deposits.ts';
import { grantCalendarMonth, splitShared } from './domain.ts';
import type { Config, Transaction } from './domain.ts';
import type { DirectExpense } from './non-invoice.ts';
import type { OverpaymentRefund } from './overpayments.ts';
import type { Document } from './store.ts';

export type Repayment = {
  transactionId: string;
  year: number;
  fund: string;
  amountCents: number;
};
export type LedgerInput = {
  depositRefunds?: DepositRefund[];
  overpaymentRefunds?: OverpaymentRefund[];
  directExpenses?: DirectExpense[];
  documents: Document[];
  transactions: Transaction[];
  links: { document: string; transactionId: string; amount: number }[];
  periods: {
    months: string[];
    receivedCents: number;
    transactionIds?: string[];
  }[];
  fees: {
    transaction: Transaction;
    allocation: { fund: string; status: string } | null;
  }[];
  repayments: Repayment[];
};
export type AccountEntry = {
  type:
    | 'expense'
    | 'reservation'
    | 'bank-fee'
    | 'repayment'
    | 'direct-expense'
    | 'deposit-refund';
  date: string;
  amountCents: number;
  documentIds: string[];
  transactionId?: string;
  costTag: string;
  payee: string;
  notes: string;
  shared: boolean;
};
export function validateBudgetYear(year: number) {
  if (!Number.isInteger(year) || year < 2020 || year > 2099) {
    throw new Error('Finanzjahr prüfen');
  }
}
export function virtualLedger(
  config: Config,
  input: LedgerInput,
  year: number,
  now = new Date(),
) {
  validateBudgetYear(year);
  const funds = config.funds.map(f => ({
    key: f.key,
    name: f.name,
    monthlyCents: f.monthlyCents,
    creditedCents: 0,
    spentCents: 0,
    depositRefundedCents: 0,
    reservedCents: 0,
    eligibleSpentCents: 0,
    ineligibleSpentCents: 0,
    reviewSpentCents: 0,
    categories: {} as Record<string, number>,
    repaidCents: 0,
    entries: [] as AccountEntry[],
  }));
  const byFund = new Map(funds.map(f => [f.key, f]));
  for (const period of input.periods) {
    if (!period.receivedCents) continue;
    const monthly = splitShared(
      period.receivedCents,
      period.months.map(month => [month, 1]),
    );
    for (const [month, amount] of Object.entries(monthly)) {
      if (!month.startsWith(`${year}-`)) continue;
      const portions = splitShared(
        amount,
        config.funds.map(fund => [fund.key, fund.monthlyCents]),
      );
      for (const [key, value] of Object.entries(portions)) {
        byFund.get(key)!.creditedCents += value;
      }
    }
  }
  const feeIds = new Set(
    input.fees.filter(row => row.allocation).map(row => row.transaction.id),
  );
  const repaymentIds = new Set(input.repayments.map(row => row.transactionId));
  const addPaid = (
    fund: string,
    amount: number,
    tag: string,
    status: string,
  ) => {
    const account = byFund.get(fund);
    if (!account) throw new Error('Finanzierung: unbekannter Kostenträger');
    account.spentCents += amount;
    account.categories[tag] = (account.categories[tag] || 0) + amount;
    if (status === 'eligible') account.eligibleSpentCents += amount;
    else if (status === 'ineligible') account.ineligibleSpentCents += amount;
    else account.reviewSpentCents += amount;
  };
  const blockedDocuments: string[] = [];
  const missingAssignments: string[] = [];
  for (const doc of input.documents) {
    const fundingYear =
      doc.assignment?.budgetYear ??
      Number((doc.fields.date || grantCalendarMonth(now)).slice(0, 4));
    const links = input.links.filter(link => link.document === doc.id);
    const yearLinks = links.filter(link =>
      input.transactions.some(
        transaction =>
          transaction.id === link.transactionId &&
          transaction.date.startsWith(`${year}-`),
      ),
    );
    if (fundingYear !== year && !yearLinks.length) continue;
    if (!doc.assignment) {
      missingAssignments.push(doc.id);
      continue;
    }
    if (doc.state === 'budget-blocked') {
      blockedDocuments.push(doc.id);
      continue;
    }
    if (!doc.fields.amountCents) continue;
    const feePaid = links
      .filter(link => feeIds.has(link.transactionId))
      .reduce((sum, link) => sum + link.amount, 0);
    const amount = Math.max(0, doc.fields.amountCents - feePaid);
    if (!amount) continue;
    const assignment = doc.assignment;
    const shares =
      assignment.kind === 'shared'
        ? splitShared(amount, config.sharedWeights)
        : {
            [assignment.kind === 'general'
              ? config.funds[4].key
              : assignment.fund]: amount,
          };
    const paymentLinks = links.filter(
      link =>
        !feeIds.has(link.transactionId) &&
        !repaymentIds.has(link.transactionId),
    );
    const paidTotal = Math.min(
      amount,
      paymentLinks.reduce((sum, link) => sum + link.amount, 0),
    );
    const reserved = fundingYear === year ? amount - paidTotal : 0;
    const allocationWeights: [string, number][] =
      assignment.kind === 'shared'
        ? config.sharedWeights
        : Object.entries(shares).filter(([, value]) => value > 0);
    const paidShares: Record<string, number> = {};
    for (const link of paymentLinks.filter(link => yearLinks.includes(link))) {
      for (const [fund, value] of Object.entries(
        splitShared(link.amount, allocationWeights),
      )) {
        paidShares[fund] = (paidShares[fund] || 0) + value;
        const transaction = input.transactions.find(
          row => row.id === link.transactionId,
        )!;
        if (value) {
          byFund.get(fund)!.entries.push({
            type: 'expense',
            date: transaction.date,
            amountCents: value,
            documentIds: [doc.id],
            transactionId: transaction.id,
            costTag: assignment.costTag,
            payee: transaction.payee || doc.fields.payee || '',
            notes: transaction.notes || doc.fields.invoice || '',
            shared: assignment.kind === 'shared',
          });
        }
      }
    }
    const reservedShares = splitShared(reserved, allocationWeights);
    const status =
      config.costTags.find(tag => tag.tag === assignment.costTag)?.status ||
      'review';
    for (const key of Object.keys(shares)) {
      addPaid(key, paidShares[key] || 0, assignment.costTag, status);
      byFund.get(key)!.reservedCents += reservedShares[key] || 0;
      if (reservedShares[key]) {
        byFund.get(key)!.entries.push({
          type: 'reservation',
          date: doc.fields.date || '',
          amountCents: reservedShares[key],
          documentIds: [doc.id],
          costTag: assignment.costTag,
          payee: doc.fields.payee || doc.name,
          notes: doc.fields.invoice || '',
          shared: assignment.kind === 'shared',
        });
      }
    }
  }
  for (const row of input.fees) {
    if (!row.allocation || !row.transaction.date.startsWith(`${year}-`)) {
      continue;
    }
    addPaid(
      row.allocation.fund,
      -row.transaction.amountCents,
      config.bankFees?.costTag || 'bankgebuehren',
      row.allocation.status,
    );
    byFund.get(row.allocation.fund)!.entries.push({
      type: 'bank-fee',
      date: row.transaction.date,
      amountCents: -row.transaction.amountCents,
      transactionId: row.transaction.id,
      documentIds: input.links
        .filter(link => link.transactionId === row.transaction.id)
        .map(link => link.document),
      costTag: config.bankFees?.costTag || 'bankgebuehren',
      payee: row.transaction.payee || 'Bank',
      notes: row.transaction.notes || '',
      shared: false,
    });
  }
  const directExpenses = input.directExpenses || [];
  for (const expense of directExpenses) {
    if (!expense.date.startsWith(`${year}-`)) continue;
    addPaid(expense.fund, expense.amountCents, expense.costTag, 'review');
    byFund.get(expense.fund)!.entries.push({
      type: 'direct-expense',
      date: expense.date,
      amountCents: expense.amountCents,
      transactionId: expense.transactionId,
      documentIds: [],
      costTag: expense.costTag,
      payee: expense.payee,
      notes: `${expense.basis.label} · ${expense.period} · ${expense.basis.kind === 'pending' ? 'Kostenart und Rechnung fehlen' : 'Nachweisprüfung offen'}`,
      shared: false,
    });
  }
  for (const repayment of input.repayments) {
    if (repayment.year === year) {
      byFund.get(repayment.fund)!.repaidCents += repayment.amountCents;
      const transaction = input.transactions.find(
        transaction => transaction.id === repayment.transactionId,
      )!;
      byFund.get(repayment.fund)!.entries.push({
        type: 'repayment',
        date: transaction.date,
        amountCents: repayment.amountCents,
        documentIds: [],
        transactionId: transaction.id,
        costTag: '',
        payee: transaction.payee || '',
        notes: transaction.notes || '',
        shared: false,
      });
    }
  }
  for (const refund of input.depositRefunds || []) {
    for (const part of refund.parts) {
      for (const portion of part.portions) {
        if (portion.year !== year) continue;
        const status =
          config.costTags.find(t => t.tag === portion.costTag)?.status ||
          'review';
        addPaid(portion.fund, -portion.amountCents, portion.costTag, status);
        const account = byFund.get(portion.fund)!;
        account.depositRefundedCents += portion.amountCents;
        account.entries.push({
          type: 'deposit-refund',
          date: refund.date,
          amountCents: -portion.amountCents,
          documentIds: [part.documentId],
          transactionId: refund.transactionId,
          costTag: portion.costTag,
          payee: refund.payee,
          notes: `Pfandrückzahlung für Budgetjahr ${year}`,
          shared: part.portions.filter(p => p.year === year).length > 1,
        });
      }
    }
  }
  const accounts = funds.map(fund => ({
    ...fund,
    entries: fund.entries.sort(
      (a, b) =>
        b.date.localeCompare(a.date) ||
        (a.transactionId || '').localeCompare(b.transactionId || ''),
    ),
    openingCents: 0,
    balanceCents: fund.creditedCents - fund.spentCents,
    availableCents: fund.creditedCents - fund.spentCents - fund.reservedCents,
    unspentCents: Math.max(0, fund.creditedCents - fund.spentCents),
    repaymentEstimateCents: Math.max(
      0,
      fund.creditedCents - fund.eligibleSpentCents,
    ),
    repaymentOutstandingCents: Math.max(
      0,
      fund.creditedCents - fund.eligibleSpentCents - fund.repaidCents,
    ),
  }));
  const reconciliation = input.transactions
    .filter(t => t.amountCents < 0 && t.date.startsWith(`${year}-`))
    .map(transaction => {
      const links = input.links.filter(
        link => link.transactionId === transaction.id,
      );
      const coveredCents = links.reduce((sum, link) => sum + link.amount, 0);
      const overpaymentReturnedCents = (input.overpaymentRefunds || [])
        .filter(r => r.sourceTransactionId === transaction.id)
        .reduce((sum, r) => sum + r.amountCents, 0);
      const directCents =
        directExpenses.find(row => row.transactionId === transaction.id)
          ?.amountCents || 0;
      const pendingCents =
        directExpenses.find(
          row =>
            row.transactionId === transaction.id &&
            row.basis.kind === 'pending',
        )?.amountCents || 0;
      const repaymentCents = input.repayments
        .filter(row => row.transactionId === transaction.id)
        .reduce((sum, row) => sum + row.amountCents, 0);
      return {
        transactionId: transaction.id,
        amountCents: -transaction.amountCents,
        coveredCents,
        overpaymentReturnedCents,
        directCents,
        pendingCents,
        evidenceReviewRequired: directCents > 0,
        remainingCents:
          -transaction.amountCents -
          coveredCents -
          repaymentCents -
          directCents -
          overpaymentReturnedCents,
        documentCount: links.length,
        isRepayment: !!repaymentCents,
        isBankFee: feeIds.has(transaction.id),
        complete:
          !pendingCents &&
          coveredCents +
            repaymentCents +
            directCents +
            overpaymentReturnedCents ===
            -transaction.amountCents,
      };
    });
  const unassignedOutgoingCents = reconciliation
    .filter(row => !row.isBankFee && !row.isRepayment)
    .reduce((sum, row) => sum + Math.max(0, row.remainingCents), 0);
  const knownIncome = new Set([
    ...input.periods.flatMap(period => period.transactionIds || []),
    ...(input.depositRefunds || []).map(r => r.transactionId),
    ...(input.overpaymentRefunds || []).map(r => r.transactionId),
  ]);
  const unassignedIncomeCents = input.transactions
    .filter(
      row =>
        row.date.startsWith(`${year}-`) &&
        row.amountCents > 0 &&
        !knownIncome.has(row.id),
    )
    .reduce((sum, row) => sum + row.amountCents, 0);
  return {
    year,
    annualAvailableCents:
      accounts.reduce((sum, account) => sum + account.availableCents, 0) -
      unassignedOutgoingCents,
    futureGrantCents: input.periods.reduce((sum, period) => {
      if (!period.receivedCents) return sum;
      const portions = splitShared(
        period.receivedCents,
        period.months.map(month => [month, 1]),
      );
      return (
        sum +
        Object.entries(portions)
          .filter(([month]) => Number(month.slice(0, 4)) > year)
          .reduce((total, [, amount]) => total + amount, 0)
      );
    }, 0),
    accounts,
    blockedDocuments,
    missingAssignments,
    reconciliation,
    importedBankNetCents: input.transactions.reduce(
      (sum, t) => sum + t.amountCents,
      0,
    ),
    bankBalanceVerified: false as const,
    openingCents: 0,
    unassignedOutgoingCents,
    unassignedIncomeCents,
    balancesAreProvisional: !!(
      unassignedOutgoingCents ||
      unassignedIncomeCents ||
      blockedDocuments.length ||
      missingAssignments.length ||
      reconciliation.some(row => row.evidenceReviewRequired)
    ),
    repaymentIsProvisional: true as const,
  };
}
