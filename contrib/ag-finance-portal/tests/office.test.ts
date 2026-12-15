import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { Worker } from 'node:worker_threads';

import { officeCalendar } from '../src/office-calendar.ts';
import {
  officeDate,
  officeFreeTimes,
  officeWeek,
  shiftOfficeDay,
} from '../src/office-times.ts';
import { portalServer } from '../src/server.ts';
import { createStore } from '../src/store.ts';

const config = JSON.parse(
  readFileSync(new URL('../config.example.json', import.meta.url), 'utf8'),
);
function fixture() {
  const directory = mkdtempSync(join(tmpdir(), 'ag-office-'));
  const filename = join(directory, 'office.sqlite');
  const store = createStore(filename, config);
  store.addUser('First', 'member', 'groupD', 'example-password-first');
  store.addUser('Second', 'member', 'groupA', 'example-password-second');
  store.addUser('Admin', 'admin', 'agGeneral', 'example-password-admin');

  const people = store.users();
  return {
    directory,
    filename,
    store,
    first: people.find(p => p.name === 'First')!,
    second: people.find(p => p.name === 'Second')!,
    admin: people.find(p => p.name === 'Admin')!,
    close() {
      store.db.close();
      rmSync(directory, { recursive: true, force: true });
    },
  };
}
const day = '2090-05-15';
const input = {
  day,
  start: '10:00',
  end: '12:00',
  title: 'Büroarbeit',
  requestKey: 'example-request-00001',
};
void test('office reservations reject every overlap, allow adjacent slots, persist and audit cancellation without touching finances', () => {
  const f = fixture();
  try {
    const office = officeCalendar(f.store);
    f.store.importTransactions('simulation', [
      {
        id: 'preserve',
        date: '2026-12-01',
        amountCents: -1234,
        payee: 'Example',
      },
    ]);
    const finance = JSON.stringify(f.store.transactions());
    const reserved = office.reserve(f.first, input);
    assert.equal(office.reserve(f.first, input).id, reserved.id);
    assert.throws(
      () => office.reserve(f.first, { ...input, title: 'Different' }),
      /Konflikt/,
    );
    for (const [start, end] of [
      ['09:00', '11:00'],
      ['11:00', '13:00'],
      ['10:30', '11:00'],
      ['09:00', '13:00'],
      ['10:00', '12:00'],
    ]) {
      assert.throws(
        () => office.reserve(f.second, { ...input, start, end }),
        /bereits reserviert/,
      );
    }
    const adjacent = office.reserve(f.second, {
      ...input,
      start: '12:00',
      end: '13:00',
    });
    assert.equal(office.list(day, day).length, 2);
    assert.throws(
      () => office.cancel(f.second, reserved.id, reserved.version),
      /Nur eigene/,
    );
    assert.throws(() => office.cancel(f.first, reserved.id, 0), /Konflikt/);
    office.cancel(f.admin, reserved.id, reserved.version);
    assert.throws(
      () => office.cancel(f.first, reserved.id, reserved.version),
      /Konflikt/,
    );
    assert.throws(() => office.reserve(f.first, input), /Konflikt/);
    office.reserve(f.second, { ...input, requestKey: 'example-request-00002' });
    office.cancel(f.second, adjacent.id, adjacent.version);
    const reopened = createStore(f.filename, config);
    assert.equal(officeCalendar(reopened).list(day, day).length, 1);
    reopened.db.close();
    assert.equal(JSON.stringify(f.store.transactions()), finance);
    assert.equal(
      f.store.auditLog().filter(row => row.action === 'office.reserve').length,
      3,
    );
    assert.equal(
      f.store.auditLog().filter(row => row.action === 'office.cancel').length,
      2,
    );
  } finally {
    f.close();
  }
});
void test('office validation and availability use explicit German civil dates and preserve summer/winter clock hours', () => {
  const f = fixture();
  try {
    const office = officeCalendar(f.store);
    for (const override of [
      { day: '2090-02-30' },
      { day: '2020-01-01' },
      { start: '24:00' },
      { end: '10:00' },
      { end: '09:00' },
      { start: '9:00' },
      { title: '' },
      { title: 'x'.repeat(121) },
      { title: 'a\nb' },
      { requestKey: 'short' },
    ]) {
      assert.throws(() => office.reserve(f.first, { ...input, ...override }));
    }
    assert.throws(() => office.list(day, shiftOfficeDay(day, 42)), /42/);
    assert.throws(() => office.list(day, shiftOfficeDay(day, -1)), /Datum/);
    assert.equal(officeDate(new Date('2026-06-01T22:30:00Z')), '2026-06-02');
    assert.equal(officeDate(new Date('2026-12-01T23:30:00Z')), '2026-12-02');
    assert.equal(officeWeek('2026-12-13'), '2026-12-07');
    assert.deepEqual(
      officeFreeTimes([
        { ...input, start: '10:00', end: '12:00' },
        { ...input, start: '14:00', end: '16:00' },
      ]),
      [
        { start: '00:00', end: '10:00' },
        { start: '12:00', end: '14:00' },
        { start: '16:00', end: '24:00' },
      ],
    );
  } finally {
    f.close();
  }
});
void test('separate SQLite connections racing for the same office slot commit exactly one reservation', async () => {
  const f = fixture();
  const workers: Worker[] = [];
  try {
    officeCalendar(f.store);
    const barrier = new SharedArrayBuffer(4);
    const result = new Promise<string[]>((resolve, reject) => {
      const results: string[] = [];
      let ready = 0;
      for (const actor of [f.first, f.second]) {
        const worker = new Worker(
          `
          const { parentPort, workerData } = require('node:worker_threads');
          (async () => {
            const { createStore } = await import(workerData.storeURL);
            const { officeCalendar } = await import(workerData.officeURL);
            const store = createStore(workerData.filename, workerData.config);
            const office = officeCalendar(store);
            parentPort.postMessage('ready');
            Atomics.wait(new Int32Array(workerData.barrier), 0, 0);
            try { office.reserve(workerData.actor, workerData.input); parentPort.postMessage('reserved'); }
            catch (e) { parentPort.postMessage(e.message.startsWith('Konflikt') ? 'conflict' : 'error:' + e.message); }
            finally { store.db.close(); }
          })().catch(error => { throw error; });
        `,
          {
            eval: true,
            workerData: {
              storeURL: new URL('../src/store.ts', import.meta.url).href,
              officeURL: new URL('../src/office-calendar.ts', import.meta.url)
                .href,
              filename: f.filename,
              config,
              actor,
              input,
              barrier,
            },
          },
        );
        workers.push(worker);
        worker.on('error', reject);
        worker.on('message', value => {
          if (value === 'ready') {
            if (++ready === 2) {
              Atomics.store(new Int32Array(barrier), 0, 1);
              Atomics.notify(new Int32Array(barrier), 0, 2);
            }
          } else {
            results.push(value);
            if (results.length === 2) resolve(results);
          }
        });
      }
    });
    assert.deepEqual((await result).sort(), ['conflict', 'reserved']);
    assert.equal(officeCalendar(f.store).list(day, day).length, 1);
  } finally {
    await Promise.all(workers.map(worker => worker.terminate()));
    f.close();
  }
});
void test('office HTTP routes require login and CSRF, hide private data, and reject concurrent reservations with 409', async () => {
  const f = fixture();
  const origin = 'http://127.0.0.1:5010';
  const server = portalServer(f.store, config, {
    origin,
    publicDir: 'dist/public',
    secure: false,
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert(address && typeof address !== 'string');
  const base = `http://127.0.0.1:${address.port}`;
  const headers = {
    Origin: origin,
    'Content-Type': 'application/json',
    'x-portal-request': '1',
  };
  try {
    assert.equal(
      (await fetch(`${base}/api/office?from=${day}&to=${day}`)).status,
      401,
    );
    const cookies = [];
    for (const [name, password] of [
      ['First', 'example-password-first'],
      ['Second', 'example-password-second'],
    ]) {
      const response = await fetch(`${base}/api/login`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ name, password }),
      });
      assert.equal(response.status, 200);
      cookies.push(response.headers.get('set-cookie')!.split(';')[0]);
    }
    assert.equal(
      (
        await fetch(`${base}/api/office/reserve`, {
          method: 'POST',
          headers: {
            ...headers,
            Cookie: cookies[0],
            Origin: 'https://invalid.example',
          },
          body: JSON.stringify(input),
        })
      ).status,
      403,
    );
    const responses = await Promise.all(
      cookies.map(Cookie =>
        fetch(`${base}/api/office/reserve`, {
          method: 'POST',
          headers: { ...headers, Cookie },
          body: JSON.stringify(input),
        }),
      ),
    );
    assert.deepEqual(
      responses.map(response => response.status).sort((a, b) => a - b),
      [200, 409],
    );
    const calendar = await (
      await fetch(`${base}/api/office?from=${day}&to=${day}`, {
        headers: { Cookie: cookies[0] },
      })
    ).json();
    assert.equal(calendar.timeZone, 'Europe/Berlin');
    assert.equal(calendar.bookings.length, 1);
    assert.deepEqual(Object.keys(calendar.bookings[0]).sort(), [
      'canEdit',
      'day',
      'end',
      'id',
      'owner',
      'ownerName',
      'start',
      'title',
      'version',
    ]);
    f.store.db
      .prepare('UPDATE users SET must_change_password=1 WHERE id=?')
      .run(f.first.id);
    assert.equal(
      (
        await fetch(`${base}/api/office?from=${day}&to=${day}`, {
          headers: { Cookie: cookies[0] },
        })
      ).status,
      403,
    );
    for (const path of ['/sw.js', '/service-worker.js']) {
      const response = await fetch(base + path);
      assert.equal(response.status, 200);
      assert.equal(response.headers.get('cache-control'), 'no-store');
      assert.equal(response.headers.get('service-worker-allowed'), '/');
      assert.match(await response.text(), /registration.unregister/);
    }
    const recovery = await fetch(`${base}/account/portal-update`);
    assert.equal(recovery.status, 200);
    assert.match(await recovery.text(), /Bunte AG/);
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
    f.close();
  }
});

void test('concurrent appointment edits from separate connections cannot overwrite each other', async () => {
  const f = fixture();
  const workers: Worker[] = [];
  try {
    const office = officeCalendar(f.store);
    const booking = office.reserve(f.first, input);
    const barrier = new SharedArrayBuffer(4);
    const results = await new Promise<string[]>((resolve, reject) => {
      const messages: string[] = [];
      let ready = 0;
      for (const title of ['Concurrent edit one', 'Concurrent edit two']) {
        const worker = new Worker(
          `
          const {parentPort,workerData}=require('node:worker_threads');
          (async()=>{
            const {createStore}=await import(workerData.storeURL);
            const {officeCalendar}=await import(workerData.officeURL);
            const store=createStore(workerData.filename,workerData.config);
            const office=officeCalendar(store);
            parentPort.postMessage('ready');
            Atomics.wait(new Int32Array(workerData.barrier),0,0);
            try {office.update(workerData.actor,workerData.booking.id,workerData.booking.version,{...workerData.booking,title:workerData.title});parentPort.postMessage('updated');}
            catch(error){parentPort.postMessage(error.message.startsWith('Konflikt')?'conflict':'error:'+error.message);}
            finally {store.db.close();}
          })().catch(error=>{throw error;});
        `,
          {
            eval: true,
            workerData: {
              storeURL: new URL('../src/store.ts', import.meta.url).href,
              officeURL: new URL('../src/office-calendar.ts', import.meta.url)
                .href,
              filename: f.filename,
              config,
              actor: f.first,
              booking,
              title,
              barrier,
            },
          },
        );
        workers.push(worker);
        worker.on('error', reject);
        worker.on('message', (message: string) => {
          if (message === 'ready') {
            if (++ready === 2) {
              Atomics.store(new Int32Array(barrier), 0, 1);
              Atomics.notify(new Int32Array(barrier), 0);
            }
          } else {
            messages.push(message);
            if (messages.length === 2) resolve(messages);
          }
        });
      }
    });
    assert.deepEqual(results.sort(), ['conflict', 'updated']);
    assert.equal(office.list(day, day)[0].version, booking.version + 1);
    assert.equal(
      f.store.auditLog().filter(row => row.action === 'office.update').length,
      1,
    );
  } finally {
    await Promise.all(workers.map(worker => worker.terminate()));
    f.close();
  }
});
