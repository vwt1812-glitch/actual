import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { extractFields } from '../src/domain.ts';
import type { Config } from '../src/domain.ts';
import { createStore } from '../src/store.ts';

void test('Invoice Total after shipping and discount wins over the Sub Total product column', () => {
  assert.equal(
    extractFields(
      'Paid\nDescription Qty Unit Price Sub Total\nExample lighting 1 260.99 260.99\nShipping 18.00\nDiscount -70.19\nInvoice Total EUR208.80',
    ).amountCents,
    20880,
  );
  assert.equal(
    extractFields(
      'Sub Total EUR 260.99\nDiscount EUR -70.19\nInvoice Total EUR 208.80',
    ).amountCents,
    20880,
  );
});

void test('a subtotal column without an actual final total cannot become a discounted invoice amount', () => {
  assert.equal(
    extractFields(
      'Description Qty Unit Price Sub Total\nExample lighting 1 260.99 260.99\nShipping EUR 18.00\nDiscount EUR -70.19',
    ).amountCents,
    undefined,
  );
  assert.equal(
    extractFields('Sub-total EUR 260.99\nDiscount EUR -70.19').amountCents,
    undefined,
  );
});

void test('correcting an unlinked invoice moves only its corrected reservation to the selected budget year', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ag-invoice-discount-'));
  const config = JSON.parse(
    readFileSync(new URL('../config.example.json', import.meta.url), 'utf8'),
  ) as Config;
  const store = createStore(join(dir, 'db.sqlite'), config);
  try {
    store.addUser(
      'Example admin',
      'admin',
      'agGeneral',
      'synthetic-invoice-discount-password',
    );
    const admin = store.users()[0];
    const assignment = {
      kind: 'group' as const,
      fund: 'groupD',
      responsible: admin.id,
      costTag: 'software',
      eligible: true,
      budgetYear: 2027,
    };
    const id = store.upload(
      admin,
      'example.pdf',
      Buffer.from('%PDF-1.4\nsynthetic discount invoice'),
      assignment,
    ).id;
    store.finishJob(id, 'synthetic original text', {
      amountCents: 26099,
      date: '2026-12-27',
      invoice: 'EXAMPLE-DISCOUNT',
    });
    const before = store.get(id);
    assert.equal(store.accounts(2027).accounts[3].reservedCents, 26099);
    store.update(admin, [
      {
        id,
        version: before.version,
        fields: { ...before.fields, amountCents: 20880 },
        assignment: { ...before.assignment!, budgetYear: 2026 },
      },
    ]);
    const after = store.get(id);
    assert.equal(after.hash, before.hash);
    assert.equal(after.text, before.text);
    assert.equal(after.fields.invoice, before.fields.invoice);
    assert.equal(after.assignment?.fund, before.assignment?.fund);
    assert.equal(after.version, before.version + 1);
    assert.equal(store.accounts(2026).accounts[3].reservedCents, 20880);
    assert.equal(store.accounts(2027).accounts[3].reservedCents, 0);
    assert.equal(store.accounts(2026).accounts[3].spentCents, 0);
    assert.equal(store.transactions().length, 0);
    assert.equal(store.links().length, 0);
    assert.throws(
      () =>
        store.update(admin, [
          { id, version: before.version, fields: before.fields },
        ]),
      /Konflikt/,
    );
  } finally {
    store.db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
