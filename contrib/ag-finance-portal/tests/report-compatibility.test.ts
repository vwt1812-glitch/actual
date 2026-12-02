import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import vm from 'node:vm';

import { splitShared } from '../src/domain.ts';
import type { Config } from '../src/domain.ts';
const require = createRequire(import.meta.url);
const example = JSON.parse(
  readFileSync(new URL('../config.example.json', import.meta.url), 'utf8'),
) as Config;
const config = {
  ...example,
  commonCategoryId: 'sim-common',
  funds: example.funds.map(f => ({ ...f, categoryId: `sim-${f.key}` })),
};
type LegacyModule = {
  allocateMonthlyGrant: () => Record<string, number>;
  splitSharedExpense: (amount: number) => Record<string, number>;
  normalizeExpense: (
    transaction: object,
    tags: { tag: string }[],
  ) => {
    amountCents: number;
    types: Config['costTags'];
    allocations: Record<string, number>;
    warnings: string[];
  };
};
function legacy(filename: string, extra: Record<string, unknown> = {}) {
  const module = { exports: {} as LegacyModule };
  const code = readFileSync(
    new URL(`../../ag-budget-reporting/${filename}`, import.meta.url),
    'utf8',
  );
  vm.runInNewContext(code, {
    module,
    exports: module.exports,
    require: (id: string) =>
      id === './config.cjs'
        ? config
        : id in extra
          ? extra[id]
          : id === '@actual-app/api'
            ? {}
            : require(id),
    console,
    Buffer,
    Uint32Array,
    process,
  });
  return module.exports;
}
void test('existing funding model and new portal use identical rounded shares', () => {
  const funding = legacy('funding-model.cjs');
  assert.equal(funding.allocateMonthlyGrant().groupA, 200000);
  for (let amount = 1; amount < 20000; amount += 37) {
    assert.equal(
      JSON.stringify(funding.splitSharedExpense(amount)),
      JSON.stringify(splitShared(amount, config.sharedWeights)),
    );
  }
});
void test('existing annual-report normalizer retains categories, tags and physical payments', () => {
  const funding = legacy('funding-model.cjs');
  const report = legacy('report.cjs', { './funding-model.cjs': funding });
  const normalized = report.normalizeExpense(
    {
      id: 'sim-tx',
      date: '2026-12-01',
      amount: -10001,
      category: 'sim-common',
      cleared: true,
      notes: '#software',
    },
    [{ tag: 'software' }],
  );
  assert.equal(normalized.amountCents, 10001);
  assert.equal(normalized.types[0].tag, 'software');
  assert.equal(
    JSON.stringify(normalized.allocations),
    JSON.stringify(splitShared(10001, config.sharedWeights)),
  );
  const noneligible = report.normalizeExpense(
    {
      id: 'sim-other',
      date: '2026-12-02',
      amount: -500,
      category: 'sim-groupD',
      cleared: true,
      notes: '#nicht-foerderfaehig',
    },
    [{ tag: 'nicht-foerderfaehig' }],
  );
  assert.equal(noneligible.amountCents, 500);
  assert.equal(noneligible.types[0].status, 'ineligible');
  assert.ok(noneligible.warnings.length);
});
