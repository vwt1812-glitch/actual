import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { bankFileService } from '../src/bank-file-service.ts';
import type { BookingClient } from '../src/bank-file-service.ts';
import {
  bankAmount,
  bankDate,
  fileDecisions,
  parseSparkasseCSV,
  parseSparkassePDF,
} from '../src/bank-files.ts';
import type { Config, Transaction, User } from '../src/domain.ts';
import { portalServer } from '../src/server.ts';
import { createStore } from '../src/store.ts';

const config: Config = JSON.parse(
  readFileSync(new URL('../config.example.json', import.meta.url), 'utf8'),
);
const account = 'DE02120300000000202051';
function csv(
  rows: {
    date: string;
    amount?: string;
    payee?: string;
    notes?: string;
    reference?: string;
  }[],
  own = account,
) {
  return Buffer.from(
    'Auftragskonto;Buchungstag;Valutadatum;Buchungstext;Verwendungszweck;Begünstigter/Zahlungspflichtiger;Kontonummer/IBAN;Betrag;Währung;Bankreferenz\r\n' +
      rows
        .map(row =>
          [
            own,
            row.date,
            row.date,
            'ÜBERWEISUNG',
            row.notes || 'SIM-Rechnung',
            row.payee || 'Büro Beispiel',
            'DE00000000000000000000',
            row.amount || '-12,34',
            'EUR',
            row.reference || '',
          ]
            .map(cell => `"${cell.replaceAll('"', '""')}"`)
            .join(';'),
        )
        .join('\r\n'),
  );
}
function fixture(
  client?: <T>(operation: (client: BookingClient) => Promise<T>) => Promise<T>,
) {
  const directory = mkdtempSync(join(tmpdir(), 'ag-bank-files-'));
  const file = join(directory, 'db.sqlite');
  const store = createStore(file, config);
  const id = store.addUser(
    'Admin',
    'admin',
    'groupA',
    'simulated-password-001',
  );
  const actor = store.users().find(user => user.id === id) as User;
  const service = bankFileService(store, config, {
    client,
    extract: async () =>
      `Sparkasse Beispiel\nIBAN: ${account}\nBuchungstag Wertstellung Empfänger Betrag\n01.12.2026 01.12.2026 Büro Beispiel | SIM-Rechnung -12,34 EUR\nNeuer Kontostand 1.234,56 EUR`,
  });
  return {
    store,
    file,
    directory,
    actor,
    service,
    cleanup() {
      store.db.close();
      rmSync(directory, { recursive: true, force: true });
    },
  };
}
function mockClient() {
  const transactions: Transaction[] = [];
  let calls = 0,
    failAfterAdd = false;
  const client: BookingClient = {
    list: async () => structuredClone(transactions),
    sync: async () => {
      if (failAfterAdd) {
        failAfterAdd = false;
        throw new Error('simulated network interruption');
      }
    },
    add: async (row, key) => {
      calls++;
      transactions.push({
        id: `actual-${calls}`,
        date: row.date,
        amountCents: row.amountCents,
        payee: row.payee,
        notes: row.notes,
        importedId: key,
      });
    },
  };
  return {
    client,
    transactions,
    get calls() {
      return calls;
    },
    interruptNextAdd() {
      const add = client.add;
      client.add = async (row, key) => {
        await add(row, key);
        failAfterAdd = true;
        client.add = add;
      };
    },
    session: async <T>(operation: (client: BookingClient) => Promise<T>) =>
      operation(client),
  };
}

void test('German cents and date parsing never rounds floating-point money or accepts impossible dates', () => {
  assert.equal(bankAmount('-1.234,56'), -123456);
  assert.equal(bankAmount('12,3'), 1230);
  assert.equal(bankAmount('12,34 S'), -1234);
  assert.equal(bankAmount('12,34-'), -1234);
  assert.equal(bankAmount('+2000'), 200000);
  assert.throws(() => bankAmount('12.34'));
  assert.throws(() => bankDate('31.02.2026'));
  assert.equal(bankDate('1.12.26'), '2026-12-01');
});
void test('Sparkasse CSV supports Unicode, Windows-1252, reordered columns and multiline quoted notes', () => {
  const file = csv([
    { date: '01.12.2026', notes: 'Rechnung; "SIM"\nzweite Zeile' },
  ]);
  const parsed = parseSparkasseCSV(file);
  assert.equal(parsed.rows[0].amountCents, -1234);
  assert.equal(parsed.rows[0].payee, 'Büro Beispiel');
  assert.match(parsed.rows[0].notes, /zweite Zeile/);
  const latin = Buffer.from(file.toString('utf8'), 'latin1');
  assert.equal(parseSparkasseCSV(latin).rows[0].payee, 'Büro Beispiel');
  const reordered = Buffer.from(
    'sep=;\nWährung;Betrag;IBAN;Begünstigter/Zahlungspflichtiger;Verwendungszweck;Buchungstag;Auftragskonto\nEUR;-12,34;DE00;Beispiel;SIM-1;01.12.2026;' +
      account,
  );
  assert.equal(parseSparkasseCSV(reordered).rows[0].amountCents, -1234);
});
void test('CSV rejects mixed accounts, non-EUR, pending and partially malformed files atomically', () => {
  const good = csv([{ date: '01.12.2026' }]).toString();
  assert.throws(() =>
    parseSparkasseCSV(Buffer.from(good.replace(';"EUR";', ';"USD";'))),
  );
  assert.throws(() =>
    parseSparkasseCSV(Buffer.from(good.replace('ÜBERWEISUNG', 'VORGEMERKT'))),
  );
  assert.throws(() => parseSparkasseCSV(Buffer.from(good + '\nBAD;ROW')));
  const second = csv([{ date: '02.12.2026' }], 'DE00000000000000000001')
    .toString()
    .split('\r\n')[1];
  assert.throws(() => parseSparkasseCSV(Buffer.from(good + '\r\n' + second)));
});
void test('Sparkasse 18-column export accepts one extra empty trailing cell without dropping real data', async () => {
  const header =
    'Auftragskonto;Buchungstag;Valutadatum;Buchungstext;Verwendungszweck;Glaeubiger ID;Mandatsreferenz;Kundenreferenz (End-to-End);Sammlerreferenz;Lastschrift Ursprungsbetrag;Auslagenersatz Ruecklastschrift;Beguenstigter/Zahlungspflichtiger;Kontonummer/IBAN;BIC (SWIFT-Code);Betrag;Waehrung;Info;Kategorie';
  // Entirely synthetic data reproducing the export's structure, not its contents.
  const cells = [
    account,
    '01.12.2026',
    '01.12.2026',
    'UEBERWEISUNG',
    'SIM-Rechnung',
    '',
    '',
    'SIM-END-01',
    '',
    '',
    '',
    'Buero Beispiel',
    'DE00000000000000000000',
    'SIMBIC',
    '-12,34',
    'EUR',
    'Umsatz gebucht',
    'Buero',
  ];
  const row = cells.join(';');
  const plain = Buffer.from(`${header}\r\n${row}\r\n`);
  const exported = Buffer.from(`${header}\r\n${row};\r\n`);
  assert.deepEqual(parseSparkasseCSV(exported), parseSparkasseCSV(plain));
  assert.equal(
    parseSparkasseCSV(exported).rows[0].notes,
    'SIM-Rechnung SIM-END-01',
  );
  assert.throws(
    () => parseSparkasseCSV(Buffer.from(`${header}\n${row};unexpected`)),
    /Spaltenzahl/,
  );
  assert.throws(
    () => parseSparkasseCSV(Buffer.from(`${header}\n${row};;`)),
    /Spaltenzahl/,
  );
  assert.throws(
    () =>
      parseSparkasseCSV(
        Buffer.from(`${header}\n${cells.slice(0, -1).join(';')}`),
      ),
    /Spaltenzahl/,
  );
  // An empty final named field still needs its own delimiter before the extra one.
  assert.equal(
    parseSparkasseCSV(
      Buffer.from(`${header}\n${cells.slice(0, -1).join(';')};;`),
    ).rows.length,
    1,
  );
  const f = fixture();
  try {
    const first = await f.service.upload(
      f.actor,
      'sparkasse-export.csv',
      exported,
    );
    await f.service.commit(
      f.actor,
      first.id,
      first.version,
      first.signature,
      [],
    );
    const repeated = await f.service.upload(
      f.actor,
      'sparkasse-ohne-abschlussspalte.csv',
      plain,
    );
    assert.equal(repeated.counts.duplicate, 1);
    assert.equal(repeated.counts.new, 0);
    assert.equal(f.store.transactions().length, 1);
  } finally {
    f.cleanup();
  }
});
void test('mixed booked and pending exports skip reservations visibly and import them once after settlement', async () => {
  const f = fixture();
  try {
    const lines = csv([
      { date: '01.12.2026', notes: 'SIM-BOOKED' },
      { date: '02.12.2026', notes: 'SIM-PENDING' },
    ])
      .toString()
      .split('\r\n');
    const original = lines
      .map((line, i) => `${line};${i === 0 ? 'Info' : 'Umsatz gebucht'}`)
      .join('\r\n');
    const mixed = Buffer.from(
      lines
        .map(
          (line, i) =>
            `${line};${i === 0 ? 'Info' : i === 2 ? 'Umsatz vorgemerkt' : 'Umsatz gebucht'}`,
        )
        .join('\r\n'),
    );
    const preview = await f.service.upload(f.actor, 'with-pending.csv', mixed);
    assert.equal(preview.counts.new, 1);
    assert.match(
      preview.file.warnings.join(' '),
      /1 vorgemerkter Umsatz nicht übernommen/,
    );
    await f.service.commit(
      f.actor,
      preview.id,
      preview.version,
      preview.signature,
      [],
    );
    const settled = await f.service.upload(
      f.actor,
      'settled.csv',
      Buffer.from(original),
    );
    assert.equal(settled.counts.new, 1);
    assert.equal(settled.counts.duplicate, 1);
    await f.service.commit(
      f.actor,
      settled.id,
      settled.version,
      settled.signature,
      [],
    );
    assert.equal(f.store.transactions().length, 2);
    const malformedPending = mixed
      .toString()
      .split('\r\n')
      .map((line, i) => (i === 2 ? line.replace('"-12,34"', '"broken"') : line))
      .join('\r\n');
    assert.throws(
      () => parseSparkasseCSV(Buffer.from(malformedPending)),
      /Betrag/,
    );
  } finally {
    f.cleanup();
  }
});
void test('three months followed by overlapping four weeks imports only the seven new days', async () => {
  const f = fixture();
  try {
    const date = (day: number) =>
      new Date(Date.UTC(2026, 8, 1 + day))
        .toISOString()
        .slice(0, 10)
        .split('-')
        .reverse()
        .join('.');
    const first = await f.service.upload(
      f.actor,
      'erste-drei-monate.csv',
      csv(
        Array.from({ length: 90 }, (_, i) => ({
          date: date(i),
          notes: `SIM-${i}`,
        })),
      ),
    );
    assert.equal(first.counts.new, 90);
    await f.service.commit(
      f.actor,
      first.id,
      first.version,
      first.signature,
      [],
    );
    const overlap = await f.service.upload(
      f.actor,
      'vier-wochen.csv',
      csv(
        Array.from({ length: 28 }, (_, i) => ({
          date: date(69 + i),
          notes: `SIM-${69 + i}`,
        })).reverse(),
      ),
    );
    assert.equal(overlap.counts.duplicate, 21);
    assert.equal(overlap.counts.new, 7);
    const result = await f.service.commit(
      f.actor,
      overlap.id,
      overlap.version,
      overlap.signature,
      [],
    );
    assert.deepEqual(result.result, { added: 7, duplicates: 21, skipped: 0 });
    assert.equal(f.store.transactions().length, 97);
    const repeat = await f.service.upload(
      f.actor,
      'anderer-dateiname.csv',
      csv(
        Array.from({ length: 90 }, (_, i) => ({
          date: date(i),
          notes: `SIM-${i}`,
        })),
      ),
    );
    assert.equal(repeat.state, 'committed');
    await f.service.commit(
      f.actor,
      repeat.id,
      repeat.version,
      repeat.signature,
      [],
    );
    assert.equal(f.store.transactions().length, 97);
  } finally {
    f.cleanup();
  }
});
void test('two real identical same-day payments survive overlap and Actual posting as two transactions', async () => {
  const mock = mockClient(),
    f = fixture(mock.session);
  try {
    const first = await f.service.upload(
      f.actor,
      'one.csv',
      csv([{ date: '01.12.2026' }, { date: '01.12.2026' }]),
    );
    await f.service.commit(
      f.actor,
      first.id,
      first.version,
      first.signature,
      [],
    );
    assert.equal(mock.calls, 2);
    assert.equal(mock.transactions.length, 2);
    assert.equal(f.store.transactions().length, 2);
    const overlap = await f.service.upload(
      f.actor,
      'two.csv',
      csv([
        { date: '01.12.2026' },
        { date: '01.12.2026' },
        { date: '02.12.2026', notes: 'SIM-new' },
      ]),
    );
    assert.equal(overlap.counts.duplicate, 2);
    await f.service.commit(
      f.actor,
      overlap.id,
      overlap.version,
      overlap.signature,
      [],
    );
    assert.equal(mock.calls, 3);
  } finally {
    f.cleanup();
  }
});
void test('existing manual or bank-synced transactions are reused without overwriting tags or amounts', async () => {
  const mock = mockClient(),
    f = fixture(mock.session);
  try {
    mock.transactions.push({
      id: 'existing',
      date: '2026-12-01',
      amountCents: -1234,
      payee: 'Büro Beispiel',
      notes: 'SIM-Rechnung',
      importedId: 'provider-original',
    });
    f.store.importTransactions('sim', mock.transactions);
    const item = await f.service.upload(
      f.actor,
      'file.csv',
      csv([{ date: '01.12.2026' }]),
    );
    assert.equal(item.counts.duplicate, 1);
    await f.service.commit(f.actor, item.id, item.version, item.signature, []);
    assert.equal(mock.calls, 0);
    assert.equal(mock.transactions[0].importedId, 'provider-original');
    const changed = await f.service.upload(
      f.actor,
      'changed.csv',
      csv([{ date: '01.12.2026', notes: 'SIM-Rechnung anderer Text' }]),
    );
    assert.equal(changed.counts.review, 1);
    await assert.rejects(
      f.service.commit(
        f.actor,
        changed.id,
        changed.version,
        changed.signature,
        [],
      ),
    );
    assert.equal(mock.calls, 0);
  } finally {
    f.cleanup();
  }
});
void test('a crash after Actual accepted a row is retried using its persisted import ID', async () => {
  const mock = mockClient(),
    f = fixture(mock.session);
  try {
    mock.interruptNextAdd();
    const item = await f.service.upload(
      f.actor,
      'file.csv',
      csv([{ date: '01.12.2026' }]),
    );
    const result = await f.service.commit(
      f.actor,
      item.id,
      item.version,
      item.signature,
      [],
    );
    assert.equal(result.posting.state, 'error');
    assert.equal(mock.calls, 1);
    await f.service.retry(f.actor);
    assert.equal(mock.calls, 1);
    assert.equal(f.store.transactions().length, 1);
    assert.equal(f.service.entries()[0].state, 'complete');
  } finally {
    f.cleanup();
  }
});
void test('a fresh Actual duplicate appearing after preview is matched before adding', async () => {
  const mock = mockClient(),
    f = fixture(mock.session);
  try {
    const item = await f.service.upload(
      f.actor,
      'file.csv',
      csv([{ date: '01.12.2026' }]),
    );
    mock.transactions.push({
      id: 'appeared-later',
      date: '2026-12-01',
      amountCents: -1234,
      payee: 'Büro Beispiel',
      notes: 'SIM-Rechnung',
    });
    await f.service.commit(f.actor, item.id, item.version, item.signature, []);
    assert.equal(mock.calls, 0);
    assert.equal(f.store.transactions()[0].id, 'appeared-later');
  } finally {
    f.cleanup();
  }
});
void test('ambiguous Actual matches are held for manual resolution without adding or deleting', async () => {
  const mock = mockClient(),
    f = fixture(mock.session);
  try {
    const item = await f.service.upload(
      f.actor,
      'file.csv',
      csv([{ date: '01.12.2026' }]),
    );
    mock.transactions.push({
      id: 'unclear',
      date: '2026-12-01',
      amountCents: -1234,
      payee: 'Büro Beispiel',
      notes: 'Manuell #software',
    });
    const result = await f.service.commit(
      f.actor,
      item.id,
      item.version,
      item.signature,
      [],
    );
    assert.equal(result.posting.state, 'review');
    assert.equal(mock.calls, 0);
    const key = f.service.entries()[0].key;
    await f.service.resolve(f.actor, key, 'existing', 'unclear');
    assert.equal(mock.calls, 0);
    assert.equal(f.store.transactions().length, 1);
    assert.equal(f.store.transactions()[0].notes, 'Manuell #software');
  } finally {
    f.cleanup();
  }
});
void test('PDF preview requires a decision for every extracted row; unsupported PDFs book nothing', async () => {
  const f = fixture();
  try {
    const item = await f.service.upload(
      f.actor,
      'umsatz.pdf',
      Buffer.from('%PDF-1.4 synthetic'),
    );
    assert.equal(item.counts.review, 1);
    await assert.rejects(
      f.service.commit(f.actor, item.id, item.version, item.signature, []),
    );
    assert.equal(f.store.transactions().length, 0);
    await f.service.commit(f.actor, item.id, item.version, item.signature, [
      { key: item.decisions[0].key, action: 'new' },
    ]);
    assert.equal(f.store.transactions().length, 1);
    assert.throws(() =>
      parseSparkassePDF(
        'Sparkasse Beispiel\nIBAN: ' + account + '\nKein lesbares Layout',
      ),
    );
  } finally {
    f.cleanup();
  }
});
void test('stale overlapping previews and changing own accounts cannot produce duplicates', async () => {
  const f = fixture();
  try {
    const one = await f.service.upload(
      f.actor,
      'one.csv',
      csv([{ date: '01.12.2026' }]),
    );
    const two = await f.service.upload(
      f.actor,
      'two.csv',
      csv([{ date: '01.12.2026' }, { date: '02.12.2026' }]),
    );
    await f.service.commit(f.actor, one.id, one.version, one.signature, []);
    await assert.rejects(
      f.service.commit(f.actor, two.id, two.version, two.signature, []),
      /Konflikt/,
    );
    const fresh = f.service.preview(two.id);
    await f.service.commit(
      f.actor,
      fresh.id,
      fresh.version,
      fresh.signature,
      [],
    );
    assert.equal(f.store.transactions().length, 2);
    await assert.rejects(
      f.service.upload(
        f.actor,
        'wrong.csv',
        csv([{ date: '03.12.2026' }], 'DE00000000000000000001'),
      ),
      /anderen Konto/,
    );
  } finally {
    f.cleanup();
  }
});
void test('same provider reference cannot silently create an amended second charge', async () => {
  const f = fixture();
  try {
    const one = await f.service.upload(
      f.actor,
      'one.csv',
      csv([{ date: '01.12.2026', reference: 'unique-bank-1' }]),
    );
    await f.service.commit(f.actor, one.id, one.version, one.signature, []);
    await assert.rejects(
      f.service.upload(
        f.actor,
        'changed.csv',
        csv([
          { date: '01.12.2026', amount: '-99,99', reference: 'unique-bank-1' },
        ]),
      ),
      /geänderte Buchungsdaten/,
    );
    assert.equal(f.store.transactions().length, 1);
  } finally {
    f.cleanup();
  }
});
void test('CSV/PDF text differences and renamed payees require review rather than creating a duplicate', () => {
  const file = parseSparkasseCSV(csv([{ date: '01.12.2026' }]));
  const decisions = fileDecisions(
    file,
    [
      {
        id: 'pdf-first',
        date: '2026-12-01',
        amountCents: -1234,
        payee: 'Sparkassen-Umsatz',
        notes: 'Büro Beispiel SIM-Rechnung',
      },
      {
        id: 'different-real-vendor',
        date: '2026-12-01',
        amountCents: -1234,
        payee: 'Anderer Laden',
        notes: 'Andere Rechnung',
      },
    ],
    new Map(),
  );
  assert.equal(decisions[0].status, 'review');
  assert.equal(decisions[0].candidates.length, 2);
});
void test('scheduled Actual reads resolve an interrupted file posting without double totals or lost receipt links', async () => {
  const mock = mockClient(),
    f = fixture(mock.session);
  try {
    mock.interruptNextAdd();
    const item = await f.service.upload(
      f.actor,
      'file.csv',
      csv([{ date: '01.12.2026' }]),
    );
    await f.service.commit(f.actor, item.id, item.version, item.signature, []);
    const stub = f.store.transactions()[0];
    const document = f.store.upload(
      f.actor,
      'receipt.pdf',
      Buffer.from('%PDF-1.4 receipt'),
    ).id;
    f.store.update(f.actor, [
      {
        id: document,
        version: 1,
        fields: { amountCents: 1234 },
        assignment: {
          responsible: f.actor.id,
          fund: 'groupA',
          kind: 'group',
          costTag: 'software',
          eligible: true,
        },
      },
    ]);
    f.store.link(f.actor, document, 2, [
      { transactionId: stub.id, amount: 1234 },
    ]);
    f.store.importTransactions('actual-import', mock.transactions);
    assert.equal(f.store.transactions().length, 1);
    assert.equal(f.store.links()[0].transactionId, mock.transactions[0].id);
    assert.equal(f.service.entries()[0].state, 'complete');
    await f.service.retry(f.actor);
    assert.equal(mock.calls, 1);
  } finally {
    f.cleanup();
  }
});
void test('placeholder references are not treated as unique bank IDs', () => {
  const file = parseSparkasseCSV(
    csv([
      { date: '01.12.2026', reference: 'NOTPROVIDED' },
      { date: '02.12.2026', reference: 'NOTPROVIDED' },
    ]),
  );
  const decisions = fileDecisions(file, [], new Map());
  assert.equal(new Set(decisions.map(row => row.key)).size, 2);
  assert.throws(() => bankDate(''));
});
void test('HTTP upload previews are read-only, booking needs admin and CSRF, repeated confirmation stays idempotent', async () => {
  const f = fixture();
  const origin = 'http://127.0.0.1:5010';
  const server = portalServer(f.store, config, {
    origin,
    secure: false,
    publicDir: join(f.directory, 'unused'),
    bankFiles: f.service,
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const url = `http://127.0.0.1:${address.port}`;
  try {
    const member = f.store.addUser(
      'Member',
      'member',
      'groupB',
      'simulated-password-002',
    );
    const memberToken = f.store.login('Member', 'simulated-password-002');
    assert.ok(member && memberToken);
    const denied = await fetch(`${url}/api/bank-files/upload`, {
      method: 'POST',
      headers: {
        cookie: `portal=${memberToken}`,
        Origin: origin,
        'x-portal-request': '1',
        'x-import-name': 'file.csv',
      },
      body: new Uint8Array(csv([{ date: '01.12.2026' }])),
    });
    assert.equal(denied.status, 403);
    const token = f.store.login('Admin', 'simulated-password-001');
    const headers = {
      cookie: `portal=${token}`,
      Origin: origin,
      'x-portal-request': '1',
    };
    const response = await fetch(`${url}/api/bank-files/upload`, {
      method: 'POST',
      headers: { ...headers, 'x-import-name': 'file.csv' },
      body: new Uint8Array(csv([{ date: '01.12.2026' }])),
    });
    assert.equal(response.status, 200);
    const preview = (await response.json()) as {
      id: string;
      version: number;
      signature: string;
    };
    assert.equal(f.store.transactions().length, 0);
    const payload = JSON.stringify({ ...preview, resolutions: [] });
    assert.equal(
      (
        await fetch(`${url}/api/bank-files/commit`, {
          method: 'POST',
          headers: { ...headers, Origin: 'https://other.invalid' },
          body: payload,
        })
      ).status,
      403,
    );
    assert.equal(
      (
        await fetch(`${url}/api/bank-files/commit`, {
          method: 'POST',
          headers,
          body: payload,
        })
      ).status,
      200,
    );
    assert.equal(
      (
        await fetch(`${url}/api/bank-files/commit`, {
          method: 'POST',
          headers,
          body: payload,
        })
      ).status,
      200,
    );
    assert.equal(f.store.transactions().length, 1);
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
    f.cleanup();
  }
});
void test('an unresolved later row rolls back the entire local booking batch', async () => {
  const f = fixture();
  try {
    f.store.importTransactions('manual', [
      {
        id: 'existing',
        date: '2026-12-02',
        amountCents: -1234,
        payee: 'Different',
        notes: 'Manuell',
      },
    ]);
    const preview = await f.service.upload(
      f.actor,
      'mixed.csv',
      csv([{ date: '01.12.2026' }, { date: '02.12.2026' }]),
    );
    assert.equal(preview.counts.new, 1);
    assert.equal(preview.counts.review, 1);
    await assert.rejects(
      f.service.commit(
        f.actor,
        preview.id,
        preview.version,
        preview.signature,
        [],
      ),
    );
    assert.equal(f.store.transactions().length, 1);
    assert.equal(f.service.entries().length, 0);
    assert.equal(f.service.preview(preview.id).state, 'preview');
  } finally {
    f.cleanup();
  }
});
void test('simultaneous repeated confirmations never call Actual add twice', async () => {
  const mock = mockClient(),
    f = fixture(mock.session);
  try {
    const add = mock.client.add;
    mock.client.add = async (row, key) => {
      await new Promise<void>(resolve => setTimeout(resolve, 10));
      await add(row, key);
    };
    const preview = await f.service.upload(
      f.actor,
      'same.csv',
      csv([{ date: '01.12.2026' }]),
    );
    await Promise.all([
      f.service.commit(
        f.actor,
        preview.id,
        preview.version,
        preview.signature,
        [],
      ),
      f.service.commit(
        f.actor,
        preview.id,
        preview.version,
        preview.signature,
        [],
      ),
    ]);
    assert.equal(mock.calls, 1);
    assert.equal(f.store.transactions().length, 1);
    assert.equal(f.service.entries().length, 1);
  } finally {
    f.cleanup();
  }
});
