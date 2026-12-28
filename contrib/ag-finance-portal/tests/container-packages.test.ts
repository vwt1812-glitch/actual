import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import {
  checkPackages,
  parsePackages,
} from '../scripts/check-container-packages.ts';

const policy = JSON.parse(
  readFileSync(
    new URL('../deploy/container-package-minimums.json', import.meta.url),
    'utf8',
  ),
) as {
  suite: string;
  minimums: Record<string, string>;
};
const previous = {
  'util-linux': '2.38.1-5+deb12u3',
  glibc: '2.36-9+deb12u14',
  expat: '2.5.0-1+deb12u5',
  pam: '1.5.2-6+deb12u2',
  libzstd: '1.5.4+dfsg2-5',
  shadow: '1:4.13+dfsg1-1+deb12u2',
  zlib: '1:1.2.13.dfsg-1',
};

void test('the seven reviewed package groups cannot pass with any previous vulnerable version or a missing group', () => {
  assert.deepEqual(
    Object.keys(policy.minimums).sort(),
    Object.keys(previous).sort(),
  );
  const fixed = Object.entries(policy.minimums).map(([source, version]) => ({
    binary: `${source}:arm64`,
    source,
    version,
  }));
  // Version ordering itself is delegated to real dpkg in the image build.
  const matchesReviewedMinimum = (installed: string, minimum: string) =>
    installed === minimum;
  assert.equal(checkPackages(policy, fixed, matchesReviewedMinimum).length, 7);
  for (const [source, version] of Object.entries(previous)) {
    assert.throws(
      () =>
        checkPackages(
          policy,
          fixed.map(row => (row.source === source ? { ...row, version } : row)),
          matchesReviewedMinimum,
        ),
      /Sicherheitsupdate fehlt/,
    );
    assert.throws(
      () =>
        checkPackages(
          policy,
          fixed.filter(row => row.source !== source),
          matchesReviewedMinimum,
        ),
      /Paketgruppe fehlt/,
    );
  }
  // A second outdated binary of the same source must not be hidden by a patched one.
  assert.throws(
    () =>
      checkPackages(
        policy,
        [
          ...fixed,
          { binary: 'libc-bin', source: 'glibc', version: previous.glibc },
        ],
        matchesReviewedMinimum,
      ),
    /libc-bin/,
  );
});

void test('package gate rejects incomplete inventory and policy instead of silently reporting success', () => {
  assert.deepEqual(parsePackages('libc6:arm64\tglibc\t2.36-9+deb12u15\r\n'), [
    { binary: 'libc6:arm64', source: 'glibc', version: '2.36-9+deb12u15' },
  ]);
  for (const text of ['', 'libc6\tglibc', 'libc6\t\tversion']) {
    assert.throws(() => parsePackages(text), /Paketmetadaten/);
  }
  assert.throws(
    () => checkPackages({ suite: 'bookworm', minimums: {} }, [], () => true),
    /Leere/,
  );
  assert.throws(
    () =>
      checkPackages(
        { suite: 'bookworm', minimums: { glibc: '' } },
        [],
        () => true,
      ),
    /Ungültiger/,
  );
});
