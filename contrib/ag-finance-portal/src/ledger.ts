import { grantCalendarMonth, splitShared } from './domain.ts';
import type { Config, Transaction } from './domain.ts';
import type { Document } from './store.ts';

export type Repayment = {
  transactionId: string;
  year: number;
  fund: string;
  amountCents: number;
};
export type LedgerInput = {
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
export function virtualLedger(
  config: Config,
  input: LedgerInput,
  year: number,
  now = new Date(),
) {
  if (!Number.isInteger(year) || year < 2020 || year > 2099) {
    throw new Error('Finanzjahr prüfen');
  }
  const funds = config.funds.map(f => ({
    key: f.key,
    name: f.name,
    monthlyCents: f.monthlyCents,
    creditedCents: 0,
    spentCents: 0,
    reservedCents: 0,
    eligibleSpentCents: 0,
    ineligibleSpentCents: 0,
    reviewSpentCents: 0,
    categories: {} as Record<string, number>,
    repaidCents: 0,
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
      }
    }
    const reservedShares = splitShared(reserved, allocationWeights);
    const status =
      config.costTags.find(tag => tag.tag === assignment.costTag)?.status ||
      'review';
    for (const key of Object.keys(shares)) {
      addPaid(key, paidShares[key] || 0, assignment.costTag, status);
      byFund.get(key)!.reservedCents += reservedShares[key] || 0;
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
  }
  for (const repayment of input.repayments) {
    if (repayment.year === year) {
      byFund.get(repayment.fund)!.repaidCents += repayment.amountCents;
    }
  }
  const accounts = funds.map(fund => ({
    ...fund,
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
      const repaymentCents = input.repayments
        .filter(row => row.transactionId === transaction.id)
        .reduce((sum, row) => sum + row.amountCents, 0);
      return {
        transactionId: transaction.id,
        amountCents: -transaction.amountCents,
        coveredCents,
        remainingCents:
          -transaction.amountCents - coveredCents - repaymentCents,
        documentCount: links.length,
        isRepayment: !!repaymentCents,
        isBankFee: feeIds.has(transaction.id),
        complete: coveredCents + repaymentCents === -transaction.amountCents,
      };
    });
  const unassignedOutgoingCents = reconciliation
    .filter(row => !row.isBankFee && !row.isRepayment)
    .reduce((sum, row) => sum + Math.max(0, row.remainingCents), 0);
  const knownIncome = new Set(
    input.periods.flatMap(period => period.transactionIds || []),
  );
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
      missingAssignments.length
    ),
    repaymentIsProvisional: true as const,
  };
}
