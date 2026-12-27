import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';

import { extractFields } from '../src/domain.ts';

void test('Gesamtsumme includes VAT and takes precedence over Gesamt netto', () => {
  const invoice =
    'Rechnung SIM-GROSS\nPosition Beispielartikel 1,00 9,15 € 9,15 €\nSumme (netto) 9,15 €\nVersand 0,00 €\nGesamt netto 9,15 €\nMehrwertsteuer (19,0%) 1,74 €\nGesamtsumme 10,89 €';
  assert.equal(extractFields(invoice).amountCents, 1089);
});

void test('explicit net and tax summaries are not used as a payable fallback', () => {
  assert.equal(
    extractFields('Gesamt netto 9,15 €\nMehrwertsteuer 1,74 €').amountCents,
    undefined,
  );
  assert.equal(
    extractFields('Rechnungsbetrag netto 9,15 € MwSt. 1,74 €').amountCents,
    undefined,
  );
  assert.equal(
    extractFields(
      'Net total EUR 9.15\nVAT total EUR 1.74\nGrand total EUR 10.89',
    ).amountCents,
    1089,
  );
  assert.equal(
    extractFields('Gesamtbetrag netto 9,15 €\nRechnungsbetrag 10,89 €')
      .amountCents,
    1089,
  );
});

void test('gross total below a column heading still ignores net and VAT columns', () => {
  const invoice =
    'Gesamt-Netto          USt.-Betrag           Rg.-Betrag EUR\n                                            incl. USt.\n     415,88                79,02                  494,90       1';
  assert.equal(extractFields(invoice).amountCents, 49490);
  assert.equal(extractFields('Gesamtsumme\n10,89 €').amountCents, 1089);
});

void test('malformed OCR at the allowed text limit cannot trap the money fallback in excessive backtracking', () => {
  // Isolate the parser so a regression cannot block the test runner itself.
  const program = `import { extractFields } from './src/domain.ts'; let text=''; for await (const chunk of process.stdin) text+=chunk; if (extractFields(text).amountCents !== undefined) process.exit(2);`;
  const result = spawnSync(
    process.execPath,
    ['--input-type=module', '-e', program],
    {
      input: '1'.repeat(100000),
      timeout: 5000,
      encoding: 'utf8',
    },
  );
  assert.equal(result.error, undefined);
  assert.equal(result.status, 0);
  assert.equal(extractFields('Amount due: EUR 1,234.56').amountCents, 123456);
  assert.equal(extractFields('Gesamtsumme 1.234,56 EUR').amountCents, 123456);
});
