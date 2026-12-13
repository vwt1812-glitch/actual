import assert from 'node:assert/strict';
import { test } from 'node:test';

import { invoiceFields } from '../src/extraction.ts';

void test('repeated personal supplier and brand letterheads are recognized without mistaking the recipient for the issuer', () => {
  const fields = invoiceFields(
    '                                  Mara Muster | Studio Beispiel\nBunte Beispiel-AG\nRechnungsnummer: TEST-001\nRechnungsdatum: 09.12.2026\nGesamtbetrag 1.797,50 EUR\nMara Muster | Studio Beispiel, Beispielstraße 1',
  );
  assert.equal(fields.payee, 'Mara Muster | Studio Beispiel');
  assert.equal(fields.amountCents, 179750);
  assert.equal(fields.invoice, 'TEST-001');
  assert.equal(
    invoiceFields(
      'Mara Muster | Studio Beispiel\nRechnungsnummer: TEST-001\nGesamtbetrag 10,00 EUR',
    ).payee,
    undefined,
  );
});
