import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

type Policy = { suite: string; minimums: Record<string, string> };
type Package = { binary: string; source: string; version: string };

export function parsePackages(text: string): Package[] {
  return text
    .trim()
    .split(/\r?\n/)
    .map(line => {
      const fields = line.split('\t');
      if (fields.length !== 3 || fields.some(field => !field.trim())) {
        throw new Error('Unvollständige Debian-Paketmetadaten');
      }
      const [binary, source, version] = fields;
      return { binary, source, version };
    });
}

export function checkPackages(
  policy: Policy,
  packages: Package[],
  atLeast: (installed: string, minimum: string) => boolean,
) {
  if (!policy.minimums || !Object.keys(policy.minimums).length) {
    throw new Error('Leere Paket-Mindeststandsliste');
  }
  return Object.entries(policy.minimums).map(([source, minimum]) => {
    if (typeof minimum !== 'string' || !minimum) {
      throw new Error(`Ungültiger Mindeststand: ${source}`);
    }
    const installed = packages.filter(pkg => pkg.source === source);
    if (!installed.length) throw new Error(`Paketgruppe fehlt: ${source}`);
    for (const pkg of installed) {
      if (!atLeast(pkg.version, minimum)) {
        throw new Error(
          `Sicherheitsupdate fehlt: ${pkg.binary} (${pkg.version} < ${minimum})`,
        );
      }
    }
    return {
      source,
      minimum,
      installed: [...new Set(installed.map(pkg => pkg.version))],
    };
  });
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const policy = JSON.parse(
    readFileSync(
      process.argv[2] ||
        new URL('../deploy/container-package-minimums.json', import.meta.url),
      'utf8',
    ),
  ) as Policy;
  const release = readFileSync('/etc/os-release', 'utf8');
  if (
    !new RegExp(`^VERSION_CODENAME="?${policy.suite}"?$`, 'm').test(release)
  ) {
    throw new Error('Paket-Mindeststände passen nicht zur Distribution');
  }
  const packages = parsePackages(
    execFileSync(
      'dpkg-query',
      ['-W', `-f=\${binary:Package}\t\${source:Package}\t\${source:Version}\n`],
      { encoding: 'utf8' },
    ),
  );
  const groups = checkPackages(policy, packages, (installed, minimum) => {
    const result = spawnSync(
      'dpkg',
      ['--compare-versions', installed, 'ge', minimum],
      { encoding: 'utf8' },
    );
    if (result.error || ![0, 1].includes(result.status ?? -1)) {
      throw new Error('Debian-Versionsvergleich fehlgeschlagen');
    }
    return result.status === 0;
  });
  console.log(JSON.stringify({ suite: policy.suite, groups }));
}
