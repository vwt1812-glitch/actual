import assert from 'node:assert/strict';

import { chromium, expect } from '@playwright/test';

const base =
  process.env.WORDPRESS_BUDGET_TEST_URL || 'http://192.168.178.93:8765';
const address = new URL(base);
assert(
  ['192.168.178.93', '127.0.0.1', 'localhost'].includes(address.hostname),
  'Use the authorized test instance',
);
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 1100 } });
const errors = [];
const requests = [];
page.on('pageerror', error => errors.push(error.message));
page.on('request', request => requests.push(request.url()));
const money = cents =>
  (cents / 100).toLocaleString('de-DE', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }) + ' €';
try {
  const response = await page.goto(base + '/transparenz/', {
    waitUntil: 'networkidle',
  });
  assert.equal(response.status(), 200);
  const widget = page.locator('.agbt');
  await expect(widget).toBeVisible();
  const year = await widget.locator('select').inputValue();
  const summary = await (
    await fetch(`https://budget.rpiblog.de/api/public/budget?year=${year}`)
  ).json();
  await expect(widget.locator('.agbt-total')).toHaveText(
    money(summary.creditedCents),
  );
  await expect(widget.locator('.agbt-available dd')).toHaveText(
    money(summary.availableCents),
  );
  await expect(widget.locator('.agbt-donut strong')).toHaveText(
    money(summary.spentCents),
  );
  await expect(widget.locator('.agbt-context')).toContainText(
    money(summary.monthlyCents),
  );
  assert.equal(
    await widget.locator('.agbt-category').count(),
    new Set(summary.categories.map(row => row.label.trim())).size,
  );
  assert.equal(await widget.getByText('1.050 €', { exact: true }).count(), 0);
  const category = widget.locator('.agbt-category').first();
  if (summary.categories.length) {
    await category.locator('summary').click();
    await expect(category).toHaveAttribute('open', '');
    await category.locator('summary').focus();
    await page.keyboard.press('Enter');
    assert.equal(await category.getAttribute('open'), null);
  }
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    assert(
      await widget.evaluate(node => node.scrollWidth <= node.clientWidth + 1),
      `Widget overflow at ${width}`,
    );
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth + 1,
      ),
      `Page overflow at ${width}`,
    );
  }
  await page.setViewportSize({ width: 1440, height: 1100 });
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({
    path: 'test-results/wordpress-budget-desktop.png',
    fullPage: true,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({
    path: 'test-results/wordpress-budget-mobile.png',
    fullPage: true,
  });
  await widget.getByRole('button', { name: 'Anzeigen', exact: true }).click();
  await page.waitForLoadState('networkidle');
  assert.equal(new URL(page.url()).searchParams.get('ag_budget_year'), year);
  await expect(page.locator('.agbt-total')).toHaveText(
    money(summary.creditedCents),
  );
  await page.goto(base + '/transparenz/?ag_budget_year=2099', {
    waitUntil: 'networkidle',
  });
  await expect(page.locator('.agbt-message')).toContainText('nicht verfügbar');
  assert.equal(await page.locator('.agbt-total').count(), 0);
  assert(
    !requests.some(url => new URL(url).hostname === 'budget.rpiblog.de'),
    'Visitor must not contact the portal',
  );
  const context = await browser.newContext({
    javaScriptEnabled: false,
    viewport: { width: 390, height: 844 },
  });
  const noJs = await context.newPage();
  await noJs.goto(base + '/transparenz/');
  await expect(noJs.locator('.agbt-total')).toHaveText(
    money(summary.creditedCents),
  );
  if (summary.categories.length) {
    await noJs.locator('.agbt-category summary').first().click();
    await expect(noJs.locator('.agbt-category').first()).toHaveAttribute(
      'open',
      '',
    );
  }
  await context.close();
  assert.deepEqual(errors, []);
  console.log(
    'WordPress budget passed: real API totals/categories, year form, invalid years, keyboard details, 320/390/768/1440 layouts, no visitor API requests, no-JavaScript rendering.',
  );
} finally {
  await browser.close();
}
