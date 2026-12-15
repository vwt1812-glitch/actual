import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { chromium, expect } from '@playwright/test';

import type { Config } from '../src/domain.ts';
import { officeCalendar } from '../src/office-calendar.ts';
import { officeDate, shiftOfficeDay } from '../src/office-times.ts';
import { portalServer } from '../src/server.ts';
import { createStore } from '../src/store.ts';
const dir = mkdtempSync(join(tmpdir(), 'ag-calendar-user-ui-'));
const config = JSON.parse(
  readFileSync('config.example.json', 'utf8'),
) as Config;
const store = createStore(join(dir, 'db.sqlite'), config);
store.addUser('Admin', 'admin', 'groupD', 'synthetic-admin-password');
const admin = store.users()[0];
store.addUser(
  'Council member',
  'member',
  'groupD',
  'synthetic-member-password',
);
store.importTransactions('synthetic', [
  {
    id: 'secret-payment',
    date: '2026-12-01',
    amountCents: -12345,
    payee: 'PRIVATE-FINANCE-SECRET',
  },
]);
const seedDocument = store.upload(
  admin,
  'private-finance.pdf',
  Buffer.from('%PDF-1.4 synthetic private original'),
);
store.finishJob(seedDocument.id, '', { amountCents: 12345 });
const partnerId = store.addUser(
  'Council partner',
  'member',
  'groupD',
  'synthetic-partner-password',
);
config.calendarCoManagers = [
  [store.users().find(u => u.name === 'Council member')!.id, partnerId],
];
const syntheticDay = shiftOfficeDay(officeDate(), 1);
const calendar = officeCalendar(store, undefined, config);
const council = store.users().find(u => u.name === 'Council member')!;
const councilBooking = calendar.reserve(council, {
  day: syntheticDay,
  start: '09:00',
  end: '10:00',
  title: 'Council member appointment',
  requestKey: 'synthetic-member-calendar',
});
const partnerBooking = calendar.reserve(
  store.users().find(u => u.id === partnerId)!,
  {
    day: syntheticDay,
    start: '10:00',
    end: '11:00',
    title: 'Council partner appointment',
    requestKey: 'synthetic-partner-calendar',
  },
);
calendar.reserve(admin, {
  day: syntheticDay,
  start: '08:00',
  end: '09:00',
  title: 'Private admin appointment',
  requestKey: 'synthetic-admin-calendar',
});
const origin = 'http://127.0.0.1:5015';
const server = portalServer(store, config, {
  origin,
  secure: false,
  publicDir: resolve('dist/public'),
});
server.listen(5015, '127.0.0.1');
await once(server, 'listening');
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
const errors: string[] = [];
page.on('pageerror', error => errors.push(error.message));
async function login(target: typeof page, name: string, password: string) {
  await target.goto(origin);
  await target.getByLabel('Benutzername').fill(name);
  await target.getByLabel('Passwort', { exact: true }).fill(password);
  await target.getByRole('button', { name: 'Anmelden', exact: true }).click();
}
try {
  await login(page, 'Council member', 'synthetic-member-password');
  await expect(
    page.getByRole('button', { name: 'Verwaltung', exact: true }),
  ).toHaveCount(0);
  await page.getByRole('button', { name: 'Bürokalender', exact: true }).click();
  await page
    .getByLabel('Benutzername für Mitarbeiterzugang')
    .fill('Office helper');
  await page
    .getByLabel('E-Mail für Passwortwiederherstellung (optional)')
    .fill('helper@example.invalid');
  await page
    .getByRole('button', { name: 'Mitarbeiterzugang anlegen', exact: true })
    .click();
  const secret = page.locator('.notice code');
  await expect(secret).toBeVisible();
  const initial = (await secret.innerText()).trim();
  assert.equal(initial.length, 32);
  assert(!JSON.stringify(store.auditLog()).includes(initial));
  await page
    .getByRole('button', { name: 'Startpasswort ausblenden', exact: true })
    .click();
  await expect(secret).toHaveCount(0);
  const staff = store.users().find(user => user.name === 'Office helper')!;
  assert.equal(staff.role, 'calendar');
  assert.equal(staff.defaultFund, '');
  await page.getByRole('button', { name: 'Abmelden', exact: true }).click();
  await expect(page.getByLabel('Benutzername')).toBeVisible();
  const staffPaths: string[] = [];
  page.on('request', request => {
    const url = new URL(request.url());
    if (url.pathname.startsWith('/api/')) staffPaths.push(url.pathname);
  });
  await login(page, 'Office helper', initial);
  await expect(
    page.getByRole('heading', {
      name: 'Persönliches Passwort festlegen',
      exact: true,
    }),
  ).toBeVisible();
  await page.getByLabel('Bisheriges Passwort').fill(initial);
  await page
    .getByLabel('Neues Passwort', { exact: true })
    .fill('personal-calendar-only-password');
  await page
    .getByLabel('Neues Passwort wiederholen')
    .fill('personal-calendar-only-password');
  await page
    .getByRole('button', { name: 'Passwort sicher ändern', exact: true })
    .click();
  await expect(page.getByLabel('Benutzername')).toBeVisible();
  await login(page, 'Office helper', 'personal-calendar-only-password');
  await expect(
    page.getByRole('heading', { name: 'Bürokalender', exact: true }),
  ).toBeVisible();
  for (const name of [
    'Belegeingang',
    'Kontoumsätze',
    'Konten',
    'Jahresprüfung',
    'Verwaltung',
  ]) {
    assert.equal(
      await page.getByRole('button', { name, exact: true }).count(),
      0,
    );
  }
  assert.equal(
    await page.getByText('PRIVATE-FINANCE-SECRET', { exact: true }).count(),
    0,
  );
  const state = await page.evaluate(
    async () => await (await fetch('/api/state')).json(),
  );
  assert.deepEqual(Object.keys(state), ['user']);
  const day = shiftOfficeDay(officeDate(), 1);
  await page.getByLabel('Tag', { exact: true }).fill(day);
  await page.getByLabel('Von', { exact: true }).fill('11:00');
  await page.getByLabel('Bis', { exact: true }).fill('12:00');
  await page
    .getByLabel('Anlass', { exact: true })
    .fill('Synthetic office work');
  await page
    .getByRole('button', { name: 'Büro verbindlich reservieren', exact: true })
    .click();
  await expect(page.locator('.office-bookings')).toContainText(
    'Synthetic office work',
  );
  assert.equal(
    await page
      .getByRole('button', {
        name: 'Reservierung bearbeiten: Private admin appointment',
        exact: true,
      })
      .count(),
    0,
  );
  await page
    .getByRole('button', {
      name: 'Reservierung bearbeiten: Council member appointment',
      exact: true,
    })
    .click();
  await expect(
    page.getByRole('heading', { name: 'Reservierung bearbeiten', exact: true }),
  ).toBeVisible();
  await page.getByLabel('Von', { exact: true }).fill('09:15');
  await page.getByLabel('Bis', { exact: true }).fill('09:45');
  await page
    .getByLabel('Anlass', { exact: true })
    .fill('Member appointment edited');
  await page
    .getByRole('button', { name: 'Änderungen speichern', exact: true })
    .click();
  await expect(page.locator('.office-bookings')).toContainText(
    'Member appointment edited',
  );
  assert.equal(
    calendar.list(day, day).find(b => b.id === councilBooking.id)!.owner,
    council.id,
  );
  await page
    .getByRole('button', {
      name: 'Reservierung bearbeiten: Council partner appointment',
      exact: true,
    })
    .click();
  await page.getByLabel('Tag', { exact: true }).fill(shiftOfficeDay(day, 1));
  await page.getByLabel('Von', { exact: true }).fill('10:15');
  await page.getByLabel('Bis', { exact: true }).fill('10:45');
  await page
    .getByLabel('Anlass', { exact: true })
    .fill('Partner meeting moved');
  await page
    .getByRole('button', { name: 'Änderungen speichern', exact: true })
    .click();
  await expect(page.locator('.office-bookings')).toContainText(
    'Partner meeting moved',
  );
  const moved = calendar
    .list(shiftOfficeDay(day, 1), shiftOfficeDay(day, 1))
    .find(b => b.id === partnerBooking.id)!;
  assert.equal(moved.owner, partnerId);
  assert.equal(moved.start, '10:15');
  page.once('dialog', dialog => void dialog.accept());
  await page
    .getByRole('button', {
      name: 'Reservierung stornieren: Partner meeting moved',
      exact: true,
    })
    .click();
  await expect(
    page
      .locator('.office-bookings li')
      .filter({ hasText: 'Partner meeting moved' }),
  ).toHaveCount(0);
  await page.getByLabel('Tag', { exact: true }).fill(day);
  await expect(page.locator('.office-bookings')).toContainText(
    'Synthetic office work',
  );
  for (const width of [320, 390, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
      'Calendar-only layout overflows',
    );
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({
    path: 'test-results/calendar-only-mobile.png',
    fullPage: true,
  });
  page.once('dialog', dialog => void dialog.accept());
  await page
    .locator('.office-bookings')
    .getByRole('button', {
      name: 'Reservierung stornieren: Synthetic office work',
      exact: true,
    })
    .click();
  await expect(
    page
      .locator('.office-bookings li')
      .filter({ hasText: 'Synthetic office work' }),
  ).toHaveCount(0);
  const allowed = new Set([
    '/api/login',
    '/api/state',
    '/api/account',
    '/api/password/change',
    '/api/logout',
    '/api/office',
    '/api/office/reserve',
    '/api/office/cancel',
    '/api/office/update',
  ]);
  assert(
    staffPaths.every(path => allowed.has(path)),
    JSON.stringify(staffPaths),
  );
  const denied = await page.request.get(origin + '/api/accounts?year=2026');
  assert.equal(denied.status(), 403);
  const adminPage = await browser.newPage();
  adminPage.on('pageerror', error => errors.push(error.message));
  await login(adminPage, 'Council partner', 'synthetic-partner-password');
  await adminPage
    .getByRole('button', { name: 'Bürokalender', exact: true })
    .click();
  const staffRow = adminPage
    .locator('.user')
    .filter({ hasText: 'Office helper' });
  await staffRow
    .getByRole('button', { name: 'Zugang deaktivieren', exact: true })
    .click();
  await expect(staffRow).toContainText('Deaktiviert');
  assert.equal((await page.request.get(origin + '/api/state')).status(), 401);
  await page.getByRole('button', { name: 'Abmelden', exact: true }).click();
  await expect(page.getByLabel('Benutzername')).toBeVisible();
  await staffRow
    .getByRole('button', { name: 'Zugang wieder aktivieren', exact: true })
    .click();
  await expect(staffRow).toContainText('Aktiv · nur Bürokalender');
  await login(page, 'Office helper', 'personal-calendar-only-password');
  await expect(
    page.getByRole('heading', { name: 'Bürokalender', exact: true }),
  ).toBeVisible();
  assert.equal(store.transactions().length, 1);
  assert.equal(store.documents().length, 1);
  assert.deepEqual(errors, []);
  console.log(
    'Calendar-only UI passed: member provisioning and shared employee management, mandatory first password change, isolated network/data, booking, delegated date/time/title editing and cancellation, protected foreign bookings, disable/re-enable and mobile layout.',
  );
} finally {
  await browser.close();
  await new Promise<void>(r => server.close(() => r()));
  store.db.close();
  rmSync(dir, { recursive: true, force: true });
}
