import assert from 'node:assert/strict';
import { once } from 'node:events';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { candidates, extractFields } from '../src/domain.ts';
import type { Assignment, Config, Transaction } from '../src/domain.ts';
import {
  annualReport,
  publicBudget,
  reportArchive,
  reportHTML,
} from '../src/reporting.ts';
import { portalServer } from '../src/server.ts';
import { createStore } from '../src/store.ts';
const config = JSON.parse(
  readFileSync(new URL('../config.example.json', import.meta.url), 'utf8'),
) as Config;
function fixture() {
  const directory = mkdtempSync(join(tmpdir(), 'ag-year-accounts-'));
  const store = createStore(join(directory, 'db.sqlite'), config, {
    now: () => new Date('2026-12-29T12:00:00Z'),
  });
  store.addUser('Admin', 'admin', 'groupD', 'simulation-admin-password');
  store.addUser('Member', 'member', 'groupD', 'simulation-member-password');
  const [admin, member] = store
    .users()
    .sort((a, b) => a.role.localeCompare(b.role));
  function grant(
    id: string,
    amountCents: number,
    period: string,
    date = '2026-11-26',
  ) {
    const row: Transaction = { id, amountCents, date, payee: 'Stadt Beispiel' };
    store.importTransactions('test', [row]);
    store.setFinancialRule(admin, id, row, store.financing().version, {
      period,
    });
  }
  function document(
    amountCents: number,
    fund = 'groupD',
    kind: Assignment['kind'] = 'group',
    marker = String(Math.random()),
  ) {
    const id = store.upload(
      member,
      `bill-${marker}.pdf`,
      Buffer.from(`%PDF-1.4 synthetic ${marker}`),
    ).id;
    store.update(admin, [
      {
        id,
        version: 1,
        fields: { amountCents, date: '2026-12-01', invoice: `SIM-${marker}` },
        assignment: {
          responsible: member.id,
          fund,
          kind,
          costTag: 'software',
          eligible: false,
          budgetYear: 2026,
        },
      },
    ]);
    return store.get(id);
  }
  return {
    store,
    admin,
    member,
    directory,
    grant,
    document,
    close() {
      store.db.close();
      rmSync(directory, { recursive: true, force: true });
    },
  };
}
void test('virtual funds receive exact grant shares, never carry surplus, and separate January advances from December bank dates', () => {
  const f = fixture();
  try {
    f.grant('retro', 3757600, 'city-2026-may-nov');
    f.grant('december', 536800, 'city-2026-dec');
    assert.deepEqual(
      f.store.accounts(2026).accounts.map(account => account.creditedCents),
      [1600000, 800000, 800000, 800000, 294400],
    );
    assert(
      f.store
        .accounts(2027)
        .accounts.every(account => account.availableCents === 0),
    );
    f.grant('january-advance', 536800, 'recurring:2027-01', '2026-12-28');
    assert.equal(f.store.accounts(2026).accounts[3].creditedCents, 800000);
    assert.equal(f.store.accounts(2027).accounts[3].creditedCents, 100000);
    assert.equal(f.store.accounts(2027).accounts[3].openingCents, 0);
    assert.equal(
      f.store.report(2026).find(row => row.transaction.id === 'january-advance')
        ?.transaction.date,
      '2026-12-28',
    );
    assert.equal(
      f.store.accounts(2026).accounts[3].repaymentOutstandingCents,
      800000,
    );
  } finally {
    f.close();
  }
});
void test('multiple invoices must sum exactly to one booking, version conflicts roll back the entire selection', () => {
  const f = fixture();
  try {
    const payment: Transaction = {
      id: 'combined',
      date: '2026-12-02',
      amountCents: -30000,
    };
    f.store.importTransactions('test', [payment]);
    const a = f.document(10000),
      b = f.document(20000);
    assert.throws(
      () =>
        f.store.linkBatch(f.member, payment.id, payment, [
          { id: a.id, version: a.version },
        ]),
      /Summe/,
    );
    assert.throws(
      () =>
        f.store.linkBatch(f.member, payment.id, payment, [
          { id: a.id, version: a.version },
          { id: b.id, version: b.version - 1 },
        ]),
      /Konflikt/,
    );
    assert.equal(f.store.links().length, 0);
    f.store.linkBatch(f.member, payment.id, payment, [
      { id: a.id, version: a.version },
      { id: b.id, version: b.version },
    ]);
    assert.equal(f.store.links().length, 2);
    const check = f.store.accounts(2026).reconciliation[0];
    assert.equal(check.complete, true);
    assert.equal(check.documentCount, 2);
    assert.equal(f.store.accounts(2026).accounts[3].spentCents, 30000);
    const extra = f.document(100);
    assert.throws(
      () =>
        f.store.link(f.member, extra.id, extra.version, [
          { transactionId: payment.id, amount: 100 },
        ]),
      /bereits belegt/,
    );
  } finally {
    f.close();
  }
});
void test('AG budget is reserved atomically and cannot be bypassed through a group assignment', () => {
  const f = fixture();
  try {
    f.grant('retro', 3757600, 'city-2026-may-nov');
    f.document(200000, 'agGeneral', 'general');
    assert.equal(f.store.accounts(2026).accounts[4].availableCents, 57600);
    assert.throws(
      () => f.document(60000, 'agGeneral', 'general'),
      /nicht genug/,
    );
    assert.throws(() => f.document(60000, 'agGeneral', 'group'), /nicht genug/);
    const pending = f.store.upload(
      f.admin,
      'large.pdf',
      Buffer.from('%PDF-1.4 large pending'),
      {
        responsible: f.admin.id,
        fund: 'agGeneral',
        kind: 'general',
        costTag: 'software',
        eligible: false,
        budgetYear: 2026,
      },
    );
    f.store.finishJob(pending.id, 'synthetic', {
      amountCents: 90000,
      date: '2026-12-01',
    });
    assert.equal(f.store.get(pending.id).state, 'budget-blocked');
    assert.equal(f.store.accounts(2026).accounts[4].availableCents, 57600);
    assert.throws(
      () =>
        f.store.upload(
          f.member,
          'foreign.pdf',
          Buffer.from('%PDF-1.4 foreign'),
          {
            responsible: f.member.id,
            fund: 'groupA',
            kind: 'group',
            costTag: 'software',
            eligible: true,
          },
        ),
      /eigene Gruppierung/,
    );
  } finally {
    f.close();
  }
});
void test('shared invoices conserve cents at 2:1:1:1, and fees never charge a group or double count linked invoices', () => {
  const f = fixture();
  try {
    f.grant('retro', 3757600, 'city-2026-may-nov');
    const shared = f.document(503, 'groupD', 'shared');
    const reserved = f.store
      .accounts(2026)
      .accounts.map(account => account.reservedCents);
    assert.deepEqual(reserved, [201, 101, 101, 100, 0]);
    const fee: Transaction = {
      id: 'fee',
      date: '2026-12-01',
      amountCents: -1200,
      notes: 'Entgeltabschluss',
    };
    f.store.importTransactions('test', [fee]);
    const receipt = f.document(1200);
    f.store.link(f.member, receipt.id, receipt.version, [
      { transactionId: fee.id, amount: 1200 },
    ]);
    assert.equal(f.store.accounts(2026).accounts[3].spentCents, 0);
    assert.equal(f.store.accounts(2026).accounts[4].spentCents, 1200);
    assert.equal(
      f.store
        .accounts(2026)
        .accounts.reduce((sum, account) => sum + account.reservedCents, 0),
      503,
    );
    assert.equal(f.store.get(shared.id).assignment?.kind, 'shared');
  } finally {
    f.close();
  }
});
void test('a second database connection cannot reserve AG money using a stale available balance', () => {
  const f = fixture();
  let second: ReturnType<typeof createStore> | undefined;
  try {
    f.grant('retro', 3757600, 'city-2026-may-nov');
    const firstDoc = f.document(200000),
      secondDoc = f.document(60000);
    second = createStore(join(f.directory, 'db.sqlite'), config);
    assert.equal(second.accounts(2026).accounts[4].availableCents, 257600);
    const assignment: Assignment = {
      responsible: f.member.id,
      fund: 'agGeneral',
      kind: 'general',
      costTag: 'software',
      eligible: false,
      budgetYear: 2026,
    };
    f.store.update(f.admin, [
      { id: firstDoc.id, version: firstDoc.version, assignment },
    ]);
    assert.throws(
      () =>
        second!.update(f.admin, [
          { id: secondDoc.id, version: secondDoc.version, assignment },
        ]),
      /nicht genug/,
    );
    assert.equal(second.get(secondDoc.id).assignment?.fund, 'groupD');
    assert.equal(second.accounts(2026).accounts[4].availableCents, 57600);
  } finally {
    second?.db.close();
    f.close();
  }
});
void test('repayment of prior-year surplus does not debit new-year budgets or disappear from bank bookkeeping', () => {
  const f = fixture();
  try {
    f.grant('retro', 3757600, 'city-2026-may-nov');
    const payment: Transaction = {
      id: 'refund',
      amountCents: -700000,
      date: '2027-02-01',
      payee: 'Stadt Beispiel',
    };
    f.store.importTransactions('test', [payment]);
    f.store.recordRepayment(f.admin, payment.id, payment, 2026, [
      { fund: 'groupD', amountCents: 700000 },
    ]);
    assert.equal(
      f.store.accounts(2026).accounts[3].repaymentOutstandingCents,
      0,
    );
    assert.equal(f.store.accounts(2027).accounts[3].spentCents, 0);
    assert.equal(
      f.store.report(2027).find(row => row.transaction.id === payment.id)
        ?.missingReceipt,
      false,
    );
    assert.equal(f.store.accounts(2027).reconciliation[0].isRepayment, true);
    assert.throws(
      () =>
        f.store.recordRepayment(f.admin, payment.id, payment, 2026, [
          { fund: 'groupD', amountCents: 700000 },
        ]),
      /bereits zugeordnet/,
    );
  } finally {
    f.close();
  }
});
void test('late payment of a prior-year invoice is paid from the new year and does not reduce prior-year repayment', () => {
  const f = fixture();
  try {
    f.grant('retro', 3757600, 'city-2026-may-nov');
    const doc = f.document(1234);
    const payment: Transaction = {
      id: 'late-payment',
      date: '2027-01-03',
      amountCents: -1234,
    };
    f.store.importTransactions('test', [payment]);
    f.store.link(f.member, doc.id, doc.version, [
      { transactionId: payment.id, amount: 1234 },
    ]);
    assert.equal(f.store.accounts(2026).accounts[3].spentCents, 0);
    assert.equal(
      f.store.accounts(2026).accounts[3].repaymentOutstandingCents,
      700000,
    );
    assert.equal(f.store.accounts(2027).accounts[3].spentCents, 1234);
    assert.equal(f.store.accounts(2027).accounts[3].openingCents, 0);
  } finally {
    f.close();
  }
});
void test('invoice extraction prefers gross payable amount over tax/net and parses named dates and seller columns', () => {
  const invoice =
    'Rechnungsdatum /Lieferdatum       28 November 2026\nRechnungsnummer SIM-GROSS-01\nZahlbetrag                      317,90 €\nRechnungsadresse          Verkauft von\nBeispiel Person           Beispiel Shop GmbH\nGesamtpreis                     317,90 €\nUSt. Gesamt                     267,14 €     50,76 €\nStammkapital: 37.500 EUR';
  const fields = extractFields(invoice);
  assert.equal(fields.amountCents, 31790);
  assert.equal(fields.date, '2026-11-28');
  assert.equal(fields.payee, 'Beispiel Shop GmbH');
  assert.equal(fields.invoice, 'SIM-GROSS-01');
  assert.equal(
    extractFields('Amount due: EUR 1,234.56\nInvoice date: 2026-12-01')
      .amountCents,
    123456,
  );
  assert(
    candidates({ ...fields, payee: 'Beispiel Shop GmbH' }, [
      {
        id: 't',
        date: '2026-11-30',
        amountCents: -31790,
        payee: 'BEISPIEL SHOP PAYMENTS EUROPE',
        notes: 'SIM-GROSS-01',
      },
    ]).ranked[0].reasons.includes('Empfänger'),
  );
});
void test('public summary is a strict single-fund projection without invoice, user, bank or other-fund details', () => {
  const f = fixture();
  try {
    f.grant('retro', 3757600, 'city-2026-may-nov');
    const doc = f.document(1234);
    const transaction: Transaction = {
      id: 'PRIVATE-TX',
      date: '2026-12-01',
      amountCents: -1234,
      payee: 'PRIVATE-VENDOR',
      iban: 'PRIVATE-IBAN',
    };
    f.store.importTransactions('test', [transaction]);
    f.store.link(f.member, doc.id, doc.version, [
      { transactionId: transaction.id, amount: 1234 },
    ]);
    const summary = publicBudget(
      f.store,
      {
        ...config,
        publicSummary: {
          fund: 'groupD',
          origin: 'https://vwt1812-glitch.github.io',
        },
      },
      2026,
    );
    assert.equal(summary.creditedCents, 700000);
    assert.equal(summary.spentCents, 1234);
    const serialized = JSON.stringify(summary);
    for (const secret of [
      'PRIVATE',
      doc.id,
      f.admin.id,
      f.member.id,
      'Politbande',
      'Tierschutzpartei',
      'Linke Liste',
      'groupA',
    ]) {
      assert(!serialized.includes(secret));
    }
    assert.throws(() => publicBudget(f.store, config, 2026), /Freigabe/);
  } finally {
    f.close();
  }
});
void test('annual archive contains account balances, assignments and originals while HTML escapes uploaded names', () => {
  const f = fixture();
  try {
    f.grant('retro', 3757600, 'city-2026-may-nov');
    f.document(1234);
    f.store.upload(
      f.member,
      '<img onerror=alert(1)>.pdf',
      Buffer.from('%PDF-1.4 escaping fixture'),
    );
    const report = annualReport(f.store, config, 2026);
    assert.equal(report.accounts.accounts[3].creditedCents, 700000);
    assert.equal(report.files.length, 2);
    assert(reportHTML(report).includes('Endkontostand'));
    assert(!reportHTML(report).includes('<img onerror='));
    assert(reportHTML(report).includes('&lt;img onerror='));
    const archive = Buffer.concat([...reportArchive(f.store, report)]);
    assert.equal(archive.readUInt32LE(0), 0x04034b50);
    assert.equal(archive.readUInt32LE(archive.length - 22), 0x06054b50);
    mkdirSync('test-results', { recursive: true });
    writeFileSync('test-results/annual-report-smoke.zip', archive);
  } finally {
    f.close();
  }
});
void test('HTTP upload requires classification; public API exposes only configured summaries and private reports require login', async () => {
  const f = fixture();
  const publicConfig = {
    ...config,
    publicSummary: {
      fund: 'groupD',
      origin: 'https://vwt1812-glitch.github.io',
    },
  };
  const server = portalServer(f.store, publicConfig, {
    origin: 'http://127.0.0.1:5019',
    publicDir: '.',
    secure: false,
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert(address && typeof address !== 'string');
  const origin = `http://127.0.0.1:${address.port}`;
  try {
    assert.equal(
      (await fetch(`${origin}/api/year-report.zip?year=2026`)).status,
      401,
    );
    const published = await fetch(
      `${origin}/api/public/budget?year=2026&fund=groupA`,
      { headers: { Origin: publicConfig.publicSummary.origin } },
    );
    assert.equal(
      published.headers.get('access-control-allow-origin'),
      publicConfig.publicSummary.origin,
    );
    assert.equal((await published.json()).name, 'PIRATEN & Humanisten e.V.');
    const token = f.store.login('Member', 'simulation-member-password')!;
    const headers = {
      origin: 'http://127.0.0.1:5019',
      'x-portal-request': '1',
      cookie: `portal=${token}`,
      'x-receipt-name': 'example.pdf',
    };
    assert.equal(
      (
        await fetch(`${origin}/api/upload`, {
          method: 'POST',
          headers,
          body: '%PDF-1.4 synthetic',
        })
      ).status,
      400,
    );
    const uploaded = await fetch(`${origin}/api/upload`, {
      method: 'POST',
      headers: {
        ...headers,
        'x-receipt-assignment': JSON.stringify({
          fund: 'groupD',
          kind: 'group',
          costTag: 'software',
          budgetYear: 2026,
        }),
      },
      body: '%PDF-1.4 synthetic',
    });
    assert.equal(uploaded.status, 200);
    assert.equal(f.store.documents()[0].assignment?.responsible, f.member.id);
    const downloaded = await fetch(`${origin}/api/year-report.zip?year=2026`, {
      headers: { cookie: `portal=${token}` },
    });
    assert.equal(downloaded.status, 200);
    assert.equal(downloaded.headers.get('content-type'), 'application/zip');
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
    f.close();
  }
});
