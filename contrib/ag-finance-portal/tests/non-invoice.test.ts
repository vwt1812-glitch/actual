import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import type { Config, Transaction } from '../src/domain.ts';
import { annualReport, publicBudget, reportHTML } from '../src/reporting.ts';
import { portalServer } from '../src/server.ts';
import { createStore } from '../src/store.ts';
const config = JSON.parse(
  readFileSync(new URL('../config.example.json', import.meta.url), 'utf8'),
) as Config;
config.publicSummary = {
  fund: 'groupD',
  origin: 'https://public.example.invalid',
};
config.costTags.push({
  tag: 'mw-personal',
  label: 'Notwendiges Personal',
  status: 'eligible',
  approval: 'yes',
  selectable: true,
});
function fixture() {
  const dir = mkdtempSync(join(tmpdir(), 'ag-noninvoice-'));
  const file = join(dir, 'test.sqlite');
  const store = createStore(file, config);
  store.addUser('Admin', 'admin', 'groupD', 'synthetic-admin-password');
  store.addUser('Member', 'member', 'groupD', 'synthetic-member-password');
  store.addUser('Other', 'member', 'groupA', 'synthetic-other-password');
  const admin = store.users().find(u => u.name === 'Admin')!;
  const member = store.users().find(u => u.name === 'Member')!;
  const other = store.users().find(u => u.name === 'Other')!;
  const tx: Transaction = {
    id: 'bank-file:test',
    importedId: 'SIM-IMPORT',
    date: '2026-12-04',
    amountCents: -12345,
    payee: 'Synthetic employee',
    notes: 'Personalzahlung',
  };
  store.importTransactions('test', [tx]);
  const basis = store.addExpenseBasis(member, {
    fund: 'groupD',
    kind: 'payroll',
    label: 'Personnel contract',
    reference: 'SIM-CONTRACT-PRIVATE; internal personnel archive',
    from: '2026-05-01',
    through: '2027-12-31',
  });
  const input = {
    transactionId: tx.id,
    expected: tx,
    basisId: basis.id,
    period: '2026-12',
    costTag: 'mw-personal',
    evidence: 'SIM-PAYROLL-PRIVATE / December payroll kept externally',
    unchanged: true,
  };
  return {
    dir,
    file,
    store,
    admin,
    member,
    other,
    tx,
    basis,
    input,
    close() {
      store.db.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}
void test('payroll references debit the group once without fabricating a receipt and remain reviewable in every report', () => {
  const f = fixture();
  try {
    const record = f.store.assignDirectExpense(f.member, f.input);
    assert.equal(record.status, 'review');
    const account = f.store
      .accounts(2026)
      .accounts.find(row => row.key === 'groupD')!;
    assert.equal(account.spentCents, 12345);
    assert.equal(account.reviewSpentCents, 12345);
    assert.equal(account.eligibleSpentCents, 0);
    assert.equal(account.balanceCents, -12345);
    assert.equal(account.entries[0].type, 'direct-expense');
    assert.equal(f.store.documents().length, 0);
    assert.equal(f.store.transactions().length, 1);
    assert(!f.store.snapshot().missing.includes(f.tx.id));
    assert.equal(f.store.accounts(2026).unassignedOutgoingCents, 0);
    assert.equal(f.store.accounts(2026).balancesAreProvisional, true);
    assert.equal(
      f.store.fundExpenses(2026).find(row => row.key === 'groupD')!.spentCents,
      12345,
    );
    assert.equal(f.store.fundingCheck(2026).needsReviewCents, 12345);
    const report = annualReport(f.store, config, 2026);
    assert.equal(report.directExpenses.length, 1);
    assert.equal(report.files.length, 0);
    assert.match(reportHTML(report), /SIM-CONTRACT-PRIVATE/);
    assert.match(reportHTML(report), /externe Nachweise/);
    assert(
      !JSON.stringify(publicBudget(f.store, config, 2026)).includes('SIM-'),
    );
    assert(f.store.auditLog().some(row => row.action === 'expense.assign'));
  } finally {
    f.close();
  }
});
void test('a contract is reusable while booking year and payroll period remain separate and no future money is invented', () => {
  const f = fixture();
  try {
    f.store.assignDirectExpense(f.member, f.input);
    const next = {
      ...f.tx,
      id: 'next',
      importedId: 'NEXT',
      date: '2027-01-03',
      amountCents: -10000,
    };
    f.store.importTransactions('test', [next]);
    f.store.assignDirectExpense(f.member, {
      ...f.input,
      transactionId: next.id,
      expected: next,
      period: '2027-01',
    });
    assert.equal(f.store.expenseBases().length, 1);
    assert.equal(f.store.accounts(2026).accounts[3].spentCents, 12345);
    assert.equal(f.store.accounts(2027).accounts[3].spentCents, 10000);
    assert.equal(f.store.accounts(2027).accounts[3].openingCents, 0);
    assert.throws(
      () =>
        f.store.assignDirectExpense(f.member, {
          ...f.input,
          period: '2030-01',
        }),
      /bereits|Datum/,
    );
  } finally {
    f.close();
  }
});
void test('role and category restrictions are enforced on the server and deletion preserves the bank transaction', () => {
  const f = fixture();
  try {
    assert.throws(
      () => f.store.addExpenseBasis(f.other, { ...f.basis, fund: 'groupD' }),
      /eigenen/,
    );
    assert.throws(
      () =>
        f.store.addExpenseBasis(f.member, { ...f.basis, fund: 'agGeneral' }),
      /eigenen/,
    );
    assert.throws(
      () => f.store.assignDirectExpense(f.other, f.input),
      /eigenen/,
    );
    assert.throws(
      () =>
        f.store.assignDirectExpense(f.member, {
          ...f.input,
          costTag: 'software',
        }),
      /Personalkosten/,
    );
    assert.throws(
      () => f.store.assignDirectExpense(f.member, { ...f.input, evidence: '' }),
      /Nachweis/,
    );
    const record = f.store.assignDirectExpense(f.member, f.input);
    const removal = {
      id: record.id,
      transactionId: f.tx.id,
      expected: f.tx,
      version: record.version,
    };
    assert.throws(
      () => f.store.removeDirectExpense(f.other, removal),
      /eigene/,
    );
    f.store.removeDirectExpense(f.member, removal);
    assert.equal(f.store.accounts(2026).accounts[3].spentCents, 0);
    assert(f.store.snapshot().missing.includes(f.tx.id));
    assert.deepEqual(f.store.transactions(), [f.tx]);
    const replacement = f.store.assignDirectExpense(f.member, f.input);
    assert.notEqual(record.id, replacement.id);
    assert.throws(
      () => f.store.removeDirectExpense(f.member, removal),
      /Konflikt/,
    );
  } finally {
    f.close();
  }
});
void test('direct assignments and receipt links, refunds, and bank fees are mutually exclusive', () => {
  const f = fixture();
  try {
    const doc = f.store.upload(
      f.member,
      'synthetic.pdf',
      Buffer.from('%PDF-1.4\nsynthetic'),
      {
        fund: 'groupD',
        kind: 'group',
        responsible: f.member.id,
        costTag: 'mw-personal',
        eligible: false,
      },
    ).id;
    f.store.finishJob(doc, '', { amountCents: 12345, date: f.tx.date });
    f.store.assignDirectExpense(f.member, f.input);
    assert.throws(
      () => f.store.assignDirectExpense(f.member, f.input),
      /bereits/,
    );
    const version = f.store.get(doc).version;
    assert.throws(
      () =>
        f.store.link(f.member, doc, version, [
          { transactionId: f.tx.id, amount: 12345 },
        ]),
      /bereits|passt/,
    );
    assert.throws(
      () => f.store.linkBatch(f.member, f.tx.id, f.tx, [{ id: doc, version }]),
      /bereits|passt/,
    );
    assert.throws(
      () =>
        f.store.setFinancialRule(
          f.admin,
          f.tx.id,
          f.tx,
          f.store.financing().version,
          { bankFee: true },
        ),
      /bereits/,
    );
    assert.throws(
      () =>
        f.store.recordRepayment(f.admin, f.tx.id, f.tx, 2025, [
          { fund: 'groupD', amountCents: 12345 },
        ]),
      /bereits/,
    );
    assert.equal(f.store.links().length, 0);
    assert.equal(f.store.accounts(2026).accounts[3].spentCents, 12345);
    const fee = {
      ...f.tx,
      id: 'fee',
      importedId: 'FEE',
      notes: 'Kontoführungsgebühr',
    };
    f.store.importTransactions('test', [fee]);
    assert.throws(
      () =>
        f.store.assignDirectExpense(f.member, {
          ...f.input,
          transactionId: fee.id,
          expected: fee,
        }),
      /bereits/,
    );
  } finally {
    f.close();
  }
});
void test('independent database connections cannot duplicate assignment and reimports cannot change an assigned payment silently', () => {
  const f = fixture();
  const other = createStore(f.file, config);
  try {
    f.store.assignDirectExpense(f.member, f.input);
    assert.throws(
      () => other.assignDirectExpense(f.member, f.input),
      /bereits/,
    );
    for (const change of [
      { amountCents: -999 },
      { date: '2026-12-05' },
      { payee: 'Different' },
      { notes: 'Kontoführungsgebühr' },
    ]) {
      assert.throws(
        () => f.store.importTransactions('test', [{ ...f.tx, ...change }]),
        /widerspricht/,
      );
    }
    const remote = { ...f.tx, id: 'actual-id' };
    f.store.importTransactions('test', [remote]);
    assert.equal(f.store.directExpenses().length, 1);
    assert.equal(f.store.directExpenses()[0].transactionId, 'actual-id');
    assert.equal(f.store.directExpenses()[0].owner, f.member.id);
    assert.equal(f.store.accounts(2026).accounts[3].spentCents, 12345);
    assert.equal(f.store.transactions().length, 1);
  } finally {
    other.db.close();
    f.close();
  }
});
void test('allowances never gain automatic eligibility and a council-member payment cannot use the exception', () => {
  const f = fixture();
  try {
    const basis = f.store.addExpenseBasis(f.member, {
      ...f.basis,
      kind: 'allowance',
      label: 'Volunteer agreement',
    });
    const input = {
      ...f.input,
      basisId: basis.id,
      evidence: 'Activity record and agreement held for individual review',
    };
    assert.throws(
      () => f.store.assignDirectExpense(f.member, input),
      /Ratsmitglieder/,
    );
    assert.throws(
      () =>
        f.store.assignDirectExpense(f.member, {
          ...input,
          recipientIsCouncilMember: true,
        }),
      /Ratsmitglieder/,
    );
    assert.equal(
      f.store.assignDirectExpense(f.member, {
        ...input,
        recipientIsCouncilMember: false,
      }).status,
      'review',
    );
    assert.equal(f.store.accounts(2026).accounts[3].eligibleSpentCents, 0);
  } finally {
    f.close();
  }
});
void test('non-invoice HTTP routes require authentication and CSRF, then restrict writes to the user group', async () => {
  const f = fixture();
  const origin = 'http://127.0.0.1';
  const server = portalServer(f.store, config, {
    origin,
    secure: false,
    publicDir: 'dist/public',
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert(address && typeof address !== 'string');
  const base = `http://127.0.0.1:${address.port}`;
  const headers: Record<string, string> = {
    Origin: origin,
    'x-portal-request': '1',
    'Content-Type': 'application/json',
  };
  try {
    assert.equal(
      (
        await fetch(base + '/api/direct-expenses', {
          method: 'POST',
          headers,
          body: JSON.stringify(f.input),
        })
      ).status,
      401,
    );
    const login = await fetch(base + '/api/login', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        name: 'Member',
        password: 'synthetic-member-password',
      }),
    });
    assert.equal(login.status, 200);
    headers.Cookie = login.headers.get('set-cookie')!.split(';')[0];
    assert.equal(
      (
        await fetch(base + '/api/direct-expenses', {
          method: 'POST',
          headers: { ...headers, Origin: 'https://untrusted.invalid' },
          body: JSON.stringify(f.input),
        })
      ).status,
      403,
    );
    assert.equal(
      (
        await fetch(base + '/api/direct-expenses', {
          method: 'POST',
          headers,
          body: JSON.stringify(f.input),
        })
      ).status,
      200,
    );
    assert.equal(
      (
        await fetch(base + '/api/direct-expenses', {
          method: 'POST',
          headers,
          body: JSON.stringify(f.input),
        })
      ).status,
      400,
    );
    const state = await (await fetch(base + '/api/state', { headers })).json();
    assert.equal(state.directExpenses.length, 1);
  } finally {
    await new Promise<void>(r => server.close(() => r()));
    f.close();
  }
});
