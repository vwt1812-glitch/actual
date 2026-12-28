import assert from 'node:assert/strict';
import { test } from 'node:test';

import { executeOCR } from '../src/ocr-process.ts';

void test('OCR children stay single-threaded even if the parent requests more OpenMP threads', async () => {
  const keys = [
    'OMP_THREAD_LIMIT',
    'OMP_NUM_THREADS',
    'OMP_WAIT_POLICY',
    'PORTAL_ISOLATED_OCR',
  ];
  const original = Object.fromEntries(keys.map(key => [key, process.env[key]]));
  try {
    process.env.OMP_THREAD_LIMIT = '64';
    process.env.OMP_NUM_THREADS = '64';
    process.env.OMP_WAIT_POLICY = 'ACTIVE';
    process.env.PORTAL_ISOLATED_OCR = '0';
    const output = await executeOCR(
      process.execPath,
      [
        '-e',
        'console.log(JSON.stringify([process.env.OMP_THREAD_LIMIT,process.env.OMP_NUM_THREADS,process.env.OMP_WAIT_POLICY]))',
      ],
      new AbortController().signal,
    );
    assert.deepEqual(JSON.parse(output.stdout), ['1', '1', 'PASSIVE']);
    assert.equal(process.env.OMP_THREAD_LIMIT, '64');
  } finally {
    for (const key of keys) {
      if (original[key] === undefined) delete process.env[key];
      else process.env[key] = original[key];
    }
  }
});
