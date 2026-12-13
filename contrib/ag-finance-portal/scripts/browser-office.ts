import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { chromium, expect } from '@playwright/test';

import { portalServer } from '../src/server.ts';
import { createStore } from '../src/store.ts';

const directory = mkdtempSync(join(tmpdir(), 'ag-office-browser-'));
const config = JSON.parse(readFileSync('config.example.json', 'utf8'));
const store = createStore(join(directory, 'office.sqlite'), config);
store.addUser('Example Admin', 'admin', 'agGeneral', 'example-admin-password');
store.addUser('Example Member', 'member', 'groupD', 'example-member-password');
store.importTransactions('sort-ui', [
  {
    id: 'z-early',
    payee: 'Frühe Zahlung',
    date: '2026-12-03',
    amountCents: -100,
    notes: 'DATUM 02.12.2026, 08.00 UHR',
  },
  {
    id: 'a-late',
    payee: 'Späte Zahlung',
    date: '2026-12-03',
    amountCents: -100,
    notes: 'DATUM 02.12.2026, 22.22 UHR',
  },
  {
    id: 'unknown',
    payee: 'Ohne Uhrzeit',
    date: '2026-12-03',
    amountCents: -100,
  },
  {
    id: 'newest-day',
    payee: 'Neuester Buchungstag',
    date: '2026-12-04',
    amountCents: -100,
  },
]);
const oldWorker = `self.addEventListener('install', event => event.waitUntil(self.skipWaiting()));
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));
self.addEventListener('fetch', event => { if(event.request.mode === 'navigate' && !new URL(event.request.url).pathname.startsWith('/account/')) event.respondWith(Promise.resolve(new Response('<title>Legacy Actual</title><p>Old offline UI</p>', {headers:{'Content-Type':'text/html'}}))); });`;
const legacy = createServer((req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader(
    'Content-Type',
    req.url === '/sw.js' ? 'text/javascript' : 'text/html',
  );
  res.end(req.url === '/sw.js' ? oldWorker : '<title>Legacy setup</title>');
});
legacy.listen(0, '127.0.0.1');
await once(legacy, 'listening');
const address = legacy.address();
assert(address && typeof address !== 'string');
const origin = `http://127.0.0.1:${address.port}`;
const server = portalServer(store, config, {
  origin,
  publicDir: resolve('dist/public'),
  secure: false,
});
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const context = await browser.newContext({
  viewport: { width: 1280, height: 900 },
});
const page = await context.newPage();
const errors: string[] = [];
page.on('pageerror', error => errors.push(error.message));
mkdirSync('test-results', { recursive: true });
try {
  await page.goto(origin);
  await page.evaluate(async () => {
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.open('actual-preserved-smoke', 1);
      request.onupgradeneeded = () =>
        request.result.createObjectStore('budgets');
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const db = request.result;
        const transaction = db.transaction('budgets', 'readwrite');
        transaction
          .objectStore('budgets')
          .put('original-private-budget', 'example');
        transaction.oncomplete = () => {
          db.close();
          resolve();
        };
      };
    });
    const cache = await caches.open('workbox-preserved-smoke');
    await cache.put('/preserved-smoke', new Response('preserved-cache'));
    await navigator.serviceWorker.register('/sw.js');
    await navigator.serviceWorker.ready;
  });
  await page.reload();
  await expect(page).toHaveTitle('Legacy Actual');
  const recoveryContext = await browser.newContext();
  const recoveryPage = await recoveryContext.newPage();
  await recoveryPage.goto(origin);
  await recoveryPage.evaluate(async () => {
    await navigator.serviceWorker.register('/sw.js');
    await navigator.serviceWorker.ready;
  });
  await recoveryPage.reload();
  await expect(recoveryPage).toHaveTitle('Legacy Actual');
  await new Promise<void>(resolve => legacy.close(() => resolve()));
  server.listen(address.port, '127.0.0.1');
  await once(server, 'listening');
  await recoveryPage
    .goto(`${origin}/account/portal-update`)
    .catch(() => undefined);
  await expect(
    recoveryPage.getByRole('button', { name: 'Anmelden', exact: true }),
  ).toBeVisible();
  assert.equal(
    await recoveryPage.evaluate(
      async () => (await navigator.serviceWorker.getRegistrations()).length,
    ),
    0,
  );
  await recoveryContext.close();
  await Promise.all([
    page.waitForURL(/portal-updated=1/),
    page
      .evaluate(async () => {
        const registration = await navigator.serviceWorker.getRegistration();
        await registration?.update();
      })
      .catch(() => undefined),
  ]);
  await expect(page).toHaveTitle('Bunte AG · Finanzen');
  await expect(
    page.getByRole('button', { name: 'Anmelden', exact: true }),
  ).toBeVisible();
  assert.equal(
    await page.evaluate(
      async () => (await navigator.serviceWorker.getRegistrations()).length,
    ),
    0,
  );
  assert.equal(
    await page.evaluate(async () => {
      const cache = await caches.open('workbox-preserved-smoke');
      return (await cache.match('/preserved-smoke'))?.text();
    }),
    'preserved-cache',
  );
  assert.equal(
    await page.evaluate(
      () =>
        new Promise((resolve, reject) => {
          const request = indexedDB.open('actual-preserved-smoke', 1);
          request.onerror = () => reject(request.error);
          request.onsuccess = () => {
            const db = request.result;
            const value = db
              .transaction('budgets')
              .objectStore('budgets')
              .get('example');
            value.onsuccess = () => {
              resolve(value.result);
              db.close();
            };
          };
        }),
    ),
    'original-private-budget',
  );
  await page.getByLabel('Benutzername').fill('Example Admin');
  await page
    .getByLabel('Passwort', { exact: true })
    .fill('example-admin-password');
  await page.getByRole('button', { name: 'Anmelden', exact: true }).click();
  await page.getByRole('button', { name: 'Kontoumsätze', exact: true }).click();
  await expect(
    page.locator('.ledger > article > div:first-child > strong'),
  ).toHaveText([
    'Neuester Buchungstag',
    'Späte Zahlung',
    'Frühe Zahlung',
    'Ohne Uhrzeit',
  ]);
  await page.getByRole('button', { name: 'Bürokalender', exact: true }).click();
  await page.getByLabel('Tag', { exact: true }).fill('2090-05-15');
  await page.getByLabel('Von', { exact: true }).fill('10:00');
  await page.getByLabel('Bis', { exact: true }).fill('12:00');
  await expect(
    page.getByText('Das Büro ist in diesem Zeitraum frei.', { exact: true }),
  ).toBeVisible();
  await page.getByLabel('Anlass', { exact: true }).fill('Gemeinsame Planung');
  await page
    .getByRole('button', { name: 'Büro verbindlich reservieren' })
    .click();
  await expect(
    page.getByText('Gemeinsame Planung', { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText('In diesem Zeitraum ist das Büro belegt.', { exact: true }),
  ).toBeVisible();
  await page.screenshot({
    path: 'test-results/office-desktop.png',
    fullPage: true,
  });
  const memberContext = await browser.newContext({
    viewport: { width: 390, height: 844 },
  });
  const member = await memberContext.newPage();
  member.on('pageerror', error => errors.push(error.message));
  await member.goto(origin);
  await member.getByLabel('Benutzername').fill('Example Member');
  await member
    .getByLabel('Passwort', { exact: true })
    .fill('example-member-password');
  await member.getByRole('button', { name: 'Anmelden', exact: true }).click();
  await member
    .getByRole('button', { name: 'Bürokalender', exact: true })
    .click();
  await member.getByLabel('Tag', { exact: true }).fill('2090-05-15');
  await member.getByLabel('Von', { exact: true }).fill('11:00');
  await member.getByLabel('Bis', { exact: true }).fill('13:00');
  await member.getByLabel('Anlass', { exact: true }).fill('Büroarbeit');
  await expect(
    member.getByText('In diesem Zeitraum ist das Büro belegt.', {
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    member.getByRole('button', { name: 'Büro verbindlich reservieren' }),
  ).toBeDisabled();
  assert.equal(
    await member
      .getByRole('button', { name: /Reservierung stornieren/ })
      .count(),
    0,
  );
  await member.getByLabel('Von', { exact: true }).fill('12:00');
  await expect(
    member.getByText('Das Büro ist in diesem Zeitraum frei.', { exact: true }),
  ).toBeVisible();
  await member
    .getByRole('button', { name: 'Büro verbindlich reservieren' })
    .click();
  await expect(member.getByText('Büroarbeit', { exact: true })).toBeVisible();
  for (const width of [320, 390]) {
    await member.setViewportSize({ width, height: 844 });
    assert(
      await member.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    );
    for (const button of await member
      .getByRole('navigation', { name: 'Bereiche' })
      .getByRole('button')
      .all()) {
      const box = await button.boundingBox();
      assert(
        box && box.x >= 0 && box.x + box.width <= width + 1 && box.height >= 44,
      );
    }
  }
  await member.screenshot({
    path: 'test-results/office-mobile.png',
    fullPage: true,
  });
  member.once('dialog', dialog => void dialog.accept());
  await member
    .getByRole('button', {
      name: 'Reservierung stornieren: Büroarbeit',
      exact: true,
    })
    .click();
  await expect(
    member.getByText('Reservierung storniert. Die Zeit ist wieder frei.', {
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    member.getByText('Das Büro ist in diesem Zeitraum frei.', { exact: true }),
  ).toBeVisible();
  assert.deepEqual(errors, []);
  await memberContext.close();
  console.log(
    'Chrome passed: legacy offline worker retired without deleting IndexedDB/cache; shared office availability, adjacent bookings, ownership, cancellation and 320/390px layout.',
  );
} finally {
  await page
    .screenshot({ path: 'test-results/office-last-state.png', fullPage: true })
    .catch(() => undefined);
  await browser.close();
  if (legacy.listening) {
    await new Promise<void>(resolve => legacy.close(() => resolve()));
  }
  if (server.listening) {
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
  store.db.close();
  rmSync(directory, { recursive: true, force: true });
}
