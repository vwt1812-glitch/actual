import { readFileSync } from 'node:fs';

import { validateConfig } from './domain.ts';
import type { Config } from './domain.ts';
export function loadConfig(): Config {
  return validateConfig(
    JSON.parse(
      readFileSync(process.env.PORTAL_CONFIG || 'config.json', 'utf8'),
    ),
  );
}
