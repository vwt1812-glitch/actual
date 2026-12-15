import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { validateConfig } from '../src/domain.ts';
import type { Config } from '../src/domain.ts';
import { officeCalendar } from '../src/office-calendar.ts';
import { officeDate, shiftOfficeDay } from '../src/office-times.ts';
import { portalServer } from '../src/server.ts';
import { createStore } from '../src/store.ts';
const config = JSON.parse(
  readFileSync(new URL('../config.example.json', import.meta.url), 'utf8'),
) as Config;
const origin = 'http://127.0.0.1';
async function fixture() {
  const fixtureConfig = structuredClone(config);
  const dir = mkdtempSync(join(tmpdir(), 'ag-calendar-access-'));
  const store = createStore(join(dir, 'db.sqlite'), fixtureConfig);
  store.addUser('Admin', 'admin', 'groupD', 'synthetic-admin-password');
  store.addUser('Member', 'member', 'groupD', 'synthetic-member-password');
  const staffId = store.addUser(
    'Calendar',
    'calendar',
    '',
    'synthetic-calendar-password',
  );
  const admin = store.users().find(row => row.name === 'Admin')!;
  const member = store.users().find(row => row.name === 'Member')!;
  const document = store.upload(
    admin,
    'private-finance.pdf',
    Buffer.from('%PDF-1.4 PRIVATE-FINANCE-SECRET'),
  ).id;
  store.importTransactions('synthetic', [
    {
      id: 'secret-payment',
      date: '2026-12-01',
      amountCents: -12345,
      payee: 'PRIVATE-FINANCE-SECRET',
    },
  ]);
  const server = portalServer(store, fixtureConfig, {
    origin,
    secure: false,
    publicDir: 'dist/public',
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert(address && typeof address !== 'string');
  const base = `http://127.0.0.1:${address.port}`;
  async function request(
    path: string,
    cookie = '',
    body?: unknown,
    method?: string,
  ) {
    return fetch(base + path, {
      method: method || (body === undefined ? 'GET' : 'POST'),
      headers: {
        Origin: origin,
        'x-portal-request': '1',
        'Content-Type': 'application/json',
        ...(cookie ? { Cookie: cookie } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  }
  async function login(name: string, password: string) {
    const response = await request('/api/login', '', { name, password });
    assert.equal(response.status, 200);
    await response.arrayBuffer();
    return response.headers.get('set-cookie')!.split(';')[0];
  }
  return {
    config: fixtureConfig,
    store,
    server,
    base,
    staffId,
    admin,
    member,
    document,
    request,
    login,
    async close() {
      await new Promise<void>(r => server.close(() => r()));
      store.db.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}
void test('calendar-only access has a minimal bootstrap and denies every financial route and unknown API by default', async () => {
  const f = await fixture();
  try {
    const cookie = await f.login('Calendar', 'synthetic-calendar-password');
    const snapshot = f.store.snapshot;
    f.store.snapshot = () => {
      throw new Error('Financial snapshot must not run for calendar user');
    };
    const response = await f.request('/api/state', cookie);
    assert.equal(response.status, 200);
    const state = await response.json();
    assert.deepEqual(Object.keys(state), ['user']);
    assert.equal(state.user.role, 'calendar');
    assert.equal(state.user.defaultFund, '');
    assert(!JSON.stringify(state).includes('PRIVATE-FINANCE'));
    f.store.snapshot = snapshot;
    const publicOrAllowed = new Set([
      '/api/login',
      '/api/logout',
      '/api/password-reset/request',
      '/api/password-reset/confirm',
      '/api/password/change',
      '/api/auth-options',
      '/api/public/budget',
      '/api/state',
      '/api/account',
      '/api/office',
      '/api/office/reserve',
      '/api/office/cancel',
      '/api/office/update',
    ]);
    const source = readFileSync(
      new URL('../src/server.ts', import.meta.url),
      'utf8',
    );
    const routes = new Set(
      [...source.matchAll(/path\s*===\s*'([^']+)'/g)]
        .map(match => match[1])
        .filter(path => path.startsWith('/api/') && !publicOrAllowed.has(path)),
    );
    routes.add(`/api/documents/${f.document}/download`);
    routes.add('/api/future-finance');
    assert(routes.size > 20);
    for (const path of routes) {
      for (const method of ['GET', 'POST']) {
        const result = await f.request(
          path,
          cookie,
          method === 'POST' ? {} : undefined,
          method,
        );
        assert.equal(result.status, 403, `${method} ${path}`);
        assert(
          !JSON.stringify(await result.json()).includes('PRIVATE-FINANCE'),
        );
      }
    }
    assert.equal((await f.request('/api/state', cookie, {})).status, 403);
    assert.equal((await f.request('/api/office/reserve', cookie)).status, 403);
    const account = await f.request('/api/account', cookie);
    assert.equal(account.status, 200);
    assert.equal((await account.json()).name, 'Calendar');
    assert(!f.store.snapshot().users.some(user => user.id === f.staffId));
  } finally {
    await f.close();
  }
});
void test('calendar staff may read, reserve and cancel their own slots, but cannot overwrite other users or bypass CSRF', async () => {
  const f = await fixture();
  try {
    const adminCookie = await f.login('Admin', 'synthetic-admin-password');
    const staffCookie = await f.login(
      'Calendar',
      'synthetic-calendar-password',
    );
    const day = shiftOfficeDay(officeDate(), 1);
    const adminResponse = await f.request('/api/office/reserve', adminCookie, {
      day,
      start: '09:00',
      end: '10:00',
      title: 'Teamtermin',
      requestKey: 'synthetic-admin-slot-001',
    });
    assert.equal(adminResponse.status, 200);
    const adminSlot = (await adminResponse.json()).booking;
    const list = await f.request(
      `/api/office?from=${day}&to=${day}`,
      staffCookie,
    );
    assert.equal(list.status, 200);
    assert(
      (await list.json()).bookings.some(
        (row: { id: string }) => row.id === adminSlot.id,
      ),
    );
    assert.equal(
      (
        await f.request('/api/office/reserve', staffCookie, {
          day,
          start: '09:30',
          end: '10:30',
          title: 'Conflicting',
          requestKey: 'synthetic-staff-slot-001',
        })
      ).status,
      409,
    );
    assert.equal(
      (
        await f.request('/api/office/cancel', staffCookie, {
          id: adminSlot.id,
          version: adminSlot.version,
        })
      ).status,
      400,
    );
    const ownResponse = await f.request('/api/office/reserve', staffCookie, {
      day,
      start: '10:00',
      end: '11:00',
      title: 'Mitarbeit',
      requestKey: 'synthetic-staff-slot-002',
    });
    assert.equal(ownResponse.status, 200);
    const own = (await ownResponse.json()).booking;
    assert.equal(own.owner, f.staffId);
    const csrf = await fetch(f.base + '/api/office/cancel', {
      method: 'POST',
      headers: { Cookie: staffCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: own.id, version: own.version }),
    });
    assert.equal(csrf.status, 403);
    assert.equal(
      (
        await f.request('/api/office/cancel', staffCookie, {
          id: own.id,
          version: own.version,
        })
      ).status,
      200,
    );
    assert.equal(f.store.transactions().length, 1);
    assert.equal(f.store.documents().length, 1);
  } finally {
    await f.close();
  }
});
void test('admins create isolated staff accounts with hashed one-time credentials, force first change, and never expose passwords in logs or lists', async () => {
  const f = await fixture();
  try {
    const adminCookie = await f.login('Admin', 'synthetic-admin-password');
    const response = await f.request('/api/calendar-users', adminCookie, {
      name: 'New calendar user',
      email: 'helper@example.invalid',
      role: 'admin',
      defaultFund: 'groupD',
    });
    assert.equal(response.status, 201);
    const created = await response.json();
    assert.equal(created.startPassword.length, 32);
    const row = f.store.db
      .prepare(
        'SELECT role,fund,password,must_change_password FROM users WHERE id=?',
      )
      .get(created.id)!;
    assert.equal(row.role, 'calendar');
    assert.equal(row.fund, '');
    assert.equal(row.must_change_password, 1);
    assert.notEqual(row.password, created.startPassword);
    assert.match(String(row.password), /^s2:/);
    assert(!JSON.stringify(f.store.auditLog()).includes(created.startPassword));
    const management = await (
      await f.request('/api/calendar-users', adminCookie)
    ).json();
    assert(!JSON.stringify(management).includes(created.startPassword));
    assert(!JSON.stringify(management).includes('helper@example.invalid'));
    const firstCookie = await f.login(created.name, created.startPassword);
    const state = await (await f.request('/api/state', firstCookie)).json();
    assert.deepEqual(Object.keys(state), ['user']);
    assert.equal(state.user.mustChangePassword, true);
    const day = officeDate();
    assert.equal(
      (await f.request(`/api/office?from=${day}&to=${day}`, firstCookie))
        .status,
      403,
    );
    assert.equal(
      (
        await f.request('/api/password/change', firstCookie, {
          currentPassword: created.startPassword,
          password: 'new-calendar-personal-password',
        })
      ).status,
      200,
    );
    assert.equal((await f.request('/api/state', firstCookie)).status, 401);
    const personalCookie = await f.login(
      created.name,
      'new-calendar-personal-password',
    );
    assert.equal(
      (await f.request(`/api/office?from=${day}&to=${day}`, personalCookie))
        .status,
      200,
    );
    assert.equal(
      (await f.request('/api/accounts?year=2026', personalCookie)).status,
      403,
    );
  } finally {
    await f.close();
  }
});
void test('disabling or changing a role revokes sessions immediately, leaves one admin, and cannot be self-escalated', async () => {
  const f = await fixture();
  try {
    const adminCookie = await f.login('Admin', 'synthetic-admin-password');
    const staffCookie = await f.login(
      'Calendar',
      'synthetic-calendar-password',
    );
    assert.equal(
      (
        await f.request('/api/users', staffCookie, {
          id: f.staffId,
          role: 'admin',
          defaultFund: 'groupD',
        })
      ).status,
      403,
    );
    assert.equal(
      (
        await f.request('/api/calendar-users/enabled', adminCookie, {
          id: f.staffId,
          enabled: false,
          expectedEnabled: true,
        })
      ).status,
      200,
    );
    assert.equal((await f.request('/api/state', staffCookie)).status, 401);
    assert.equal(
      (
        await f.request('/api/calendar-users/enabled', adminCookie, {
          id: f.staffId,
          enabled: false,
          expectedEnabled: true,
        })
      ).status,
      409,
    );
    assert(
      (await (await f.request('/api/calendar-users', adminCookie)).json()).some(
        (row: { id: string; enabled: boolean }) =>
          row.id === f.staffId && !row.enabled,
      ),
    );
    assert.equal(
      (
        await f.request('/api/calendar-users/enabled', adminCookie, {
          id: f.staffId,
          enabled: true,
          expectedEnabled: false,
        })
      ).status,
      200,
    );
    const memberCookie = await f.login('Member', 'synthetic-member-password');
    assert.equal(
      (
        await f.request('/api/users', adminCookie, {
          id: f.member.id,
          role: 'calendar',
          defaultFund: 'groupD',
        })
      ).status,
      200,
    );
    assert.equal((await f.request('/api/state', memberCookie)).status, 401);
    const restricted = await f.login('Member', 'synthetic-member-password');
    assert.equal(
      (await f.request('/api/report?year=2026', restricted)).status,
      403,
    );
    assert.equal(
      (await (await f.request('/api/state', restricted)).json()).user
        .defaultFund,
      '',
    );
    assert.equal(
      (
        await f.request('/api/users', adminCookie, {
          id: f.admin.id,
          role: 'calendar',
          defaultFund: '',
        })
      ).status,
      400,
    );
    assert.equal(
      f.store.users().find(user => user.id === f.admin.id)!.role,
      'admin',
    );
    f.store.db
      .prepare('UPDATE users SET role=? WHERE id=?')
      .run('unexpected-role', f.staffId);
    assert.throws(() => f.store.users(), /Kontorolle/);
  } finally {
    await f.close();
  }
});

void test('members provision only calendar users and manage only their own employees even within the same group', async () => {
  const f = await fixture();
  try {
    f.store.addUser(
      'Same group colleague',
      'member',
      'groupD',
      'synthetic-colleague-password',
    );
    const memberCookie = await f.login('Member', 'synthetic-member-password');
    const colleagueCookie = await f.login(
      'Same group colleague',
      'synthetic-colleague-password',
    );
    const adminCookie = await f.login('Admin', 'synthetic-admin-password');
    const staffCookie = await f.login(
      'Calendar',
      'synthetic-calendar-password',
    );
    const createdResponse = await f.request(
      '/api/calendar-users',
      memberCookie,
      {
        name: 'Members helper',
        role: 'admin',
        manager: f.admin.id,
        defaultFund: 'groupD',
      },
    );
    assert.equal(createdResponse.status, 201);
    const created = await createdResponse.json();
    assert.equal(
      f.store.db
        .prepare('SELECT manager FROM calendar_user_managers WHERE user=?')
        .get(created.id)!.manager,
      f.member.id,
    );
    const createdUser = f.store.users().find(u => u.id === created.id)!;
    assert.equal(createdUser.role, 'calendar');
    assert.equal(createdUser.defaultFund, '');
    assert.equal(createdUser.mustChangePassword, true);
    const list = async (cookie: string) =>
      await (await f.request('/api/calendar-users', cookie)).json();
    assert.deepEqual(
      (await list(memberCookie)).map((u: { id: string }) => u.id),
      [created.id],
    );
    assert.deepEqual(await list(colleagueCookie), []);
    assert.equal((await list(adminCookie)).length, 2);
    for (const id of [created.id, f.staffId, f.admin.id]) {
      assert.equal(
        (
          await f.request('/api/calendar-users/enabled', colleagueCookie, {
            id,
            enabled: false,
            expectedEnabled: true,
          })
        ).status,
        403,
      );
    }
    assert.equal(
      (
        await f.request('/api/calendar-users/enabled', memberCookie, {
          id: f.staffId,
          enabled: false,
          expectedEnabled: true,
        })
      ).status,
      403,
    );
    assert.equal(
      (
        await f.request('/api/users', memberCookie, {
          id: created.id,
          role: 'admin',
          defaultFund: 'groupD',
        })
      ).status,
      403,
    );
    const csrf = await fetch(f.base + '/api/calendar-users', {
      method: 'POST',
      headers: { Cookie: memberCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'No CSRF' }),
    });
    assert.equal(csrf.status, 403);
    assert.equal(
      (
        await f.request('/api/calendar-users', staffCookie, {
          name: 'No delegation',
        })
      ).status,
      403,
    );
    const helperCookie = await f.login(created.name, created.startPassword);
    assert.equal(
      (
        await f.request('/api/calendar-users/enabled', memberCookie, {
          id: created.id,
          enabled: false,
          expectedEnabled: true,
        })
      ).status,
      200,
    );
    assert.equal((await f.request('/api/state', helperCookie)).status, 401);
    assert.equal(
      (
        await f.request('/api/calendar-users/enabled', memberCookie, {
          id: created.id,
          enabled: false,
          expectedEnabled: true,
        })
      ).status,
      409,
    );
    assert.equal(
      (
        await f.request('/api/calendar-users/enabled', memberCookie, {
          id: created.id,
          enabled: true,
          expectedEnabled: false,
        })
      ).status,
      200,
    );
    assert.equal((await f.request('/api/state', helperCookie)).status, 401);
    assert.equal(
      (
        await f.request('/api/calendar-users/enabled', adminCookie, {
          id: created.id,
          enabled: false,
          expectedEnabled: true,
        })
      ).status,
      200,
    );
    assert.equal(f.store.transactions().length, 1);
    assert.equal(f.store.documents().length, 1);
  } finally {
    await f.close();
  }
});

void test('explicit co-managers share each others staff while every other account remains isolated', async () => {
  const f = await fixture();
  try {
    const partnerId = f.store.addUser(
      'Partner',
      'member',
      'groupD',
      'synthetic-partner-password',
    );
    f.store.addUser(
      'Other council member',
      'member',
      'groupD',
      'synthetic-other-password',
    );
    f.config.calendarCoManagers = [[f.member.id, partnerId]];
    const one = await f.login('Member', 'synthetic-member-password');
    const two = await f.login('Partner', 'synthetic-partner-password');
    const outsider = await f.login(
      'Other council member',
      'synthetic-other-password',
    );
    const admin = await f.login('Admin', 'synthetic-admin-password');
    const create = async (cookie: string, name: string) => {
      const response = await f.request('/api/calendar-users', cookie, {
        name,
        calendarCoManagers: [[f.admin.id]],
        manager: f.admin.id,
      });
      assert.equal(response.status, 201);
      return await response.json();
    };
    const first = await create(one, 'Shared helper one');
    const second = await create(two, 'Shared helper two');
    const privateHelper = await create(outsider, 'Other helper');
    const list = async (cookie: string) =>
      (await (await f.request('/api/calendar-users', cookie)).json())
        .map((u: { id: string }) => u.id)
        .sort((a: string, b: string) => a.localeCompare(b));
    assert.deepEqual(
      await list(one),
      [first.id, second.id].sort((a: string, b: string) => a.localeCompare(b)),
    );
    assert.deepEqual(
      await list(two),
      [first.id, second.id].sort((a: string, b: string) => a.localeCompare(b)),
    );
    assert.deepEqual(await list(outsider), [privateHelper.id]);
    const staffSession = await f.login(first.name, first.startPassword);
    assert.equal(
      (
        await f.request('/api/calendar-users/enabled', two, {
          id: first.id,
          enabled: false,
          expectedEnabled: true,
        })
      ).status,
      200,
    );
    assert.equal((await f.request('/api/state', staffSession)).status, 401);
    assert.equal(
      (
        await f.request('/api/calendar-users/enabled', one, {
          id: first.id,
          enabled: true,
          expectedEnabled: false,
        })
      ).status,
      200,
    );
    assert.equal(
      (
        await f.request('/api/calendar-users/enabled', one, {
          id: second.id,
          enabled: false,
          expectedEnabled: true,
        })
      ).status,
      200,
    );
    for (const [cookie, id] of [
      [outsider, first.id],
      [one, privateHelper.id],
      [two, privateHelper.id],
      [one, f.staffId],
    ]) {
      assert.equal(
        (
          await f.request('/api/calendar-users/enabled', cookie, {
            id,
            enabled: false,
            expectedEnabled: true,
          })
        ).status,
        403,
      );
    }
    assert.equal((await list(admin)).length, 4);
    assert.equal((await f.request('/api/state', one)).status, 200);
    assert.equal(
      (
        await f.request('/api/users', two, {
          id: first.id,
          role: 'admin',
          defaultFund: 'groupD',
        })
      ).status,
      403,
    );
    assert.equal(
      f.store.users().find(u => u.id === first.id)!.role,
      'calendar',
    );
    f.config.calendarCoManagers = [];
    assert.deepEqual(await list(two), [second.id]);
    assert.equal(
      (
        await f.request('/api/calendar-users/enabled', two, {
          id: first.id,
          enabled: false,
          expectedEnabled: true,
        })
      ).status,
      403,
    );
  } finally {
    await f.close();
  }
});
void test('co-manager configuration rejects ambiguous or invalid account identities', () => {
  for (const groups of [
    null,
    'all',
    [[]],
    [['same', 'same']],
    [
      ['one', 'two'],
      ['two', 'three'],
    ],
    [['one', "x') OR 1=1"]],
  ]) {
    assert.throws(
      () =>
        validateConfig({
          ...config,
          calendarCoManagers: groups as Config['calendarCoManagers'],
        }),
      /Kontokonfiguration/,
    );
  }
  assert.deepEqual(
    validateConfig({ ...config, calendarCoManagers: [['one', 'two']] })
      .calendarCoManagers,
    [['one', 'two']],
  );
});

void test('employees edit their assigned group including both explicit co-managers, without touching unrelated groups or ownership', async () => {
  const f = await fixture();
  try {
    const partner = f.store.addUser(
      'Group partner',
      'member',
      'groupD',
      'synthetic-partner-password',
    );
    const other = f.store.addUser(
      'Other group',
      'member',
      'groupA',
      'synthetic-other-password',
    );
    const staff = f.store.addUser(
      'Assigned helper',
      'calendar',
      '',
      'synthetic-helper-password',
    );
    const teammate = f.store.addUser(
      'Team helper',
      'calendar',
      '',
      'synthetic-team-password',
    );
    const otherStaff = f.store.addUser(
      'Other helper',
      'calendar',
      '',
      'synthetic-other-helper-password',
    );
    for (const [user, manager] of [
      [staff, f.member.id],
      [teammate, partner],
      [otherStaff, other],
    ]) {
      f.store.db
        .prepare('INSERT INTO calendar_user_managers(user,manager) VALUES(?,?)')
        .run(user, manager);
    }
    f.config.calendarCoManagers = [[f.member.id, partner]];
    const office = officeCalendar(f.store, undefined, f.config);
    const day = shiftOfficeDay(officeDate(), 2);
    const owners = [
      f.member.id,
      partner,
      teammate,
      other,
      otherStaff,
      f.admin.id,
      staff,
      f.staffId,
    ];
    const bookings = owners.map((id, index) =>
      office.reserve(
        f.store.users().find(u => u.id === id)!,
        {
          day,
          start: `${String(9 + index).padStart(2, '0')}:00`,
          end: `${String(10 + index).padStart(2, '0')}:00`,
          title: `Synthetic ${index}`,
          requestKey: `synthetic-edit-slot-${index}`,
        },
      ),
    );
    const cookie = await f.login(
      'Assigned helper',
      'synthetic-helper-password',
    );
    const list = async () =>
      await (
        await f.request(
          `/api/office?from=${day}&to=${shiftOfficeDay(day, 1)}`,
          cookie,
        )
      ).json();
    const listed = (await list()).bookings;
    for (const row of listed) {
      assert.equal(
        row.canEdit,
        [f.member.id, partner, teammate, staff].includes(row.owner),
      );
    }
    const original = bookings[0];
    const changedResponse = await f.request('/api/office/update', cookie, {
      id: original.id,
      version: original.version,
      day: shiftOfficeDay(day, 1),
      start: '08:00',
      end: '09:30',
      title: 'Changed by group employee',
      owner: f.admin.id,
      manager: f.admin.id,
    });
    assert.equal(changedResponse.status, 200);
    const changed = (await changedResponse.json()).booking;
    assert.equal(changed.owner, f.member.id);
    assert.equal(changed.version, original.version + 1);
    assert.equal(changed.day, shiftOfficeDay(day, 1));
    assert.equal(
      (
        await f.request('/api/office/update', cookie, {
          ...original,
          title: 'Stale overwrite',
        })
      ).status,
      409,
    );
    const partnerBooking = bookings[1];
    const shortened = await f.request('/api/office/update', cookie, {
      ...partnerBooking,
      end: '10:30',
      title: 'Shorter partner meeting',
    });
    assert.equal(shortened.status, 200);
    const shorter = (await shortened.json()).booking;
    assert.equal(
      (
        await f.request('/api/office/update', cookie, {
          ...shorter,
          start: '11:30',
          end: '12:30',
        })
      ).status,
      409,
    );
    assert.equal(
      (
        await f.request('/api/office/update', cookie, {
          ...shorter,
          day: '2020-01-01',
        })
      ).status,
      400,
    );
    assert.equal(
      (await f.request('/api/office/update', cookie, { ...shorter, title: '' }))
        .status,
      400,
    );
    for (const index of [3, 4, 5, 7]) {
      assert.equal(
        (
          await f.request('/api/office/update', cookie, {
            ...bookings[index],
            title: 'Forbidden edit',
            canEdit: true,
          })
        ).status,
        400,
      );
      assert.equal(
        (
          await f.request('/api/office/cancel', cookie, {
            id: bookings[index].id,
            version: bookings[index].version,
          })
        ).status,
        400,
      );
    }
    const csrf = await fetch(f.base + '/api/office/update', {
      method: 'POST',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...changed, title: 'No origin' }),
    });
    assert.equal(csrf.status, 403);
    assert.equal(
      (
        await f.request('/api/office/update', '', {
          ...changed,
          title: 'Anonymous',
        })
      ).status,
      401,
    );
    assert.equal(
      (
        await f.request('/api/office/cancel', cookie, {
          id: shorter.id,
          version: shorter.version,
        })
      ).status,
      200,
    );
    const audit = f.store
      .auditLog()
      .find(
        row => row.action === 'office.update' && row.entity === original.id,
      )!;
    assert.equal(audit.actor, staff);
    assert.equal(
      (
        await f.request('/api/calendar-users', cookie, {
          name: 'No staff delegation',
        })
      ).status,
      403,
    );
    assert.equal(
      (await f.request('/api/accounts?year=2026', cookie)).status,
      403,
    );
    assert.equal(f.store.documents().length, 1);
    assert.equal(f.store.transactions().length, 1);
    f.store.db
      .prepare('DELETE FROM calendar_user_managers WHERE user=?')
      .run(staff);
    assert.equal(
      (
        await f.request('/api/office/update', cookie, {
          ...changed,
          title: 'After revocation',
        })
      ).status,
      400,
    );
    assert.equal(
      (
        await f.request('/api/office/update', cookie, {
          ...bookings[6],
          title: 'Still own booking',
        })
      ).status,
      200,
    );
  } finally {
    await f.close();
  }
});
void test('office delegation follows current assignments and active member roles, not names or a shared default fund', async () => {
  const f = await fixture();
  try {
    const staff = f.store.addUser(
      'Assigned helper',
      'calendar',
      '',
      'synthetic-helper-password',
    );
    const teammate = f.store.addUser(
      'Unrelated same fund',
      'member',
      'groupD',
      'synthetic-other-password',
    );
    f.store.db
      .prepare('INSERT INTO calendar_user_managers(user,manager) VALUES(?,?)')
      .run(staff, f.member.id);
    const office = officeCalendar(f.store, undefined, f.config);
    const day = shiftOfficeDay(officeDate(), 3);
    const own = office.reserve(f.member, {
      day,
      start: '10:00',
      end: '11:00',
      title: 'Member appointment',
      requestKey: 'synthetic-delegation-slot',
    });
    const other = office.reserve(
      f.store.users().find(u => u.id === teammate)!,
      {
        day,
        start: '12:00',
        end: '13:00',
        title: 'Unrelated appointment',
        requestKey: 'synthetic-delegation-slot',
      },
    );
    const employee = f.store.users().find(u => u.id === staff)!;
    assert.throws(
      () =>
        office.update(employee, other.id, other.version, {
          ...other,
          title: 'No shared ownership',
        }),
      /Nur eigene/,
    );
    f.store.db
      .prepare('UPDATE users SET enabled=0 WHERE id=?')
      .run(f.member.id);
    assert.throws(
      () =>
        office.update(employee, own.id, own.version, {
          ...own,
          title: 'Disabled principal',
        }),
      /Nur eigene/,
    );
    f.store.db
      .prepare("UPDATE users SET enabled=1,role='calendar' WHERE id=?")
      .run(f.member.id);
    assert.throws(
      () => office.cancel(employee, own.id, own.version),
      /Nur eigene/,
    );
    f.store.db
      .prepare("UPDATE users SET role='member' WHERE id=?")
      .run(f.member.id);
    f.config.calendarCoManagers = [[f.member.id, teammate]];
    assert.equal(
      office.update(employee, other.id, other.version, {
        ...other,
        title: 'Explicit co-manager',
      }).owner,
      teammate,
    );
    f.config.calendarCoManagers = [];
    const current = office.list(day, day).find(b => b.id === other.id)!;
    assert.throws(
      () =>
        office.update(employee, current.id, current.version, {
          ...current,
          title: 'Revoked co-manager',
        }),
      /Nur eigene/,
    );
  } finally {
    await f.close();
  }
});
