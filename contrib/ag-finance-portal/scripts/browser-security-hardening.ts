import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { chromium, expect } from '@playwright/test';

import type { Config } from '../src/domain.ts';
import { portalServer } from '../src/server.ts';
import { createStore } from '../src/store.ts';

// Synthetic accounts and an ephemeral database; never use deployment configuration.
const config = JSON.parse(
  readFileSync('config.example.json', 'utf8'),
) as Config;
delete config.actual;
const directory = mkdtempSync(join(tmpdir(), 'ag-local-security-ui-'));
const store = createStore(join(directory, 'fixture.sqlite'), config);
const password = randomBytes(24).toString('base64url');
store.addUser('Local admin', 'admin', 'groupD', password);
store.addUser('Local member', 'member', 'groupD', password);
const origin = 'http://127.0.0.1:5016';
const server = portalServer(store, config, {
  origin,
  secure: false,
  publicDir: resolve('dist/public'),
  onSecurityAlert: () => undefined,
});
server.listen(5016, '127.0.0.1');
await once(server, 'listening');
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  for (let attempt = 0; attempt < 5; attempt++) {
    const response = await fetch(origin + '/api/login', {
      method: 'POST',
      headers: { Origin: origin, 'x-portal-request': '1' },
      body: JSON.stringify({ name: 'Local unknown', password }),
    });
    assert.equal(response.status, 401);
    await response.arrayBuffer();
  }
  const page = await browser.newPage();
  await page.route('**/*', route => {
    if (new URL(route.request().url()).origin === origin) {
      return route.continue();
    }
    return route.abort();
  });
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  async function login(name: string) {
    await page.setViewportSize({ width: 320, height: 900 });
    await page.goto(origin);
    const passwordInput = page.getByLabel('Passwort', { exact: true });
    const visibility = page.getByRole('checkbox', {
      name: 'Passwort anzeigen',
      exact: true,
    });
    await expect(passwordInput).toHaveAttribute('type', 'password');
    await expect(visibility).not.toBeChecked();
    await passwordInput.fill(password);
    await visibility.check();
    await expect(passwordInput).toHaveAttribute('type', 'text');
    await expect(passwordInput).toHaveValue(password);
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    );
    await visibility.focus();
    await visibility.press('Space');
    await expect(passwordInput).toHaveAttribute('type', 'password');
    await expect(passwordInput).toHaveValue(password);
    await page.getByLabel('Benutzername').fill(name);
    await page.getByRole('button', { name: 'Anmelden', exact: true }).click();
    await expect(
      page.getByRole('button', { name: 'Abmelden', exact: true }),
    ).toBeVisible();
  }
  await login('Local admin');
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.getByRole('button', { name: 'Verwaltung', exact: true }).click();
  const heading = page.getByRole('heading', {
    name: 'Sicherheitshinweise',
    exact: true,
  });
  await expect(heading).toBeVisible();
  await expect(
    page.getByText('Fehlgeschlagene Anmeldungen', { exact: true }),
  ).toBeVisible();
  await expect(page.getByRole('alert')).toContainText(
    'Auffällige Zugriffsversuche erkannt',
  );
  const card = page.locator('section').filter({ has: heading });
  await expect(card).toContainText('Warnschwelle erreicht');
  for (const raw of [password, 'Local unknown', '127.0.0.1']) {
    assert(!(await card.innerText()).includes(raw));
  }
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(heading).toBeVisible();
    const layout = await page.evaluate(() => ({
      width: window.innerWidth,
      scroll: document.documentElement.scrollWidth,
      outside: Array.from(document.querySelectorAll('body *'))
        .filter(
          element =>
            element.getBoundingClientRect().right > window.innerWidth + 1,
        )
        .map(element => `${element.tagName}.${element.className}`)
        .slice(0, 15),
    }));
    assert(layout.scroll <= layout.width, JSON.stringify(layout));
  }
  await card
    .getByRole('button', {
      name: 'Aktualisieren',
      exact: true,
    })
    .click();
  await expect(card).toContainText('Warnschwelle erreicht');
  await page.getByRole('button', { name: 'Abmelden', exact: true }).click();
  await login('Local member');
  await expect(
    page.getByRole('button', { name: 'Verwaltung', exact: true }),
  ).toHaveCount(0);
  assert.equal(
    await page.evaluate(
      async () => (await fetch('/api/security-events')).status,
    ),
    403,
  );
  assert.deepEqual(errors, []);
  console.log(
    JSON.stringify({
      localOnly: true,
      adminWarning: true,
      loginPasswordVisibility: true,
      privateSubjects: true,
      memberDenied: true,
      mobileWidths: [320, 390, 768, 1440],
      browserErrors: 0,
    }),
  );
} finally {
  await browser.close();
  server.closeAllConnections();
  await new Promise<void>(resolve => server.close(() => resolve()));
  store.db.close();
  rmSync(directory, { recursive: true, force: true });
}
