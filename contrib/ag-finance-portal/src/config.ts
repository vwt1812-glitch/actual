import { readFileSync } from 'node:fs';

import { validateConfig } from './domain.ts';
import type { Config } from './domain.ts';
export function loadConfig(): Config {
  return validateConfig(
    mergeCostGuide(
      JSON.parse(
        readFileSync(process.env.PORTAL_CONFIG || 'config.json', 'utf8'),
      ),
    ),
  );
}
export function mergeCostGuide(config: Config): Config {
  if (config.costGuide !== 'city-2014') return config;
  const guide = JSON.parse(
    readFileSync('positivliste.example.json', 'utf8').replace(/^\uFEFF/, ''),
  ) as { notice: string; costTags: Config['costTags'] };
  return {
    ...config,
    costGuideNotice: guide.notice,
    bankFees: config.bankFees
      ? {
          ...config.bankFees,
          fund: config.funds[4].key,
          costTag: 'mw-kontofuehrung',
        }
      : undefined,
    costTags: [
      ...config.costTags
        .filter(tag => !guide.costTags.some(row => row.tag === tag.tag))
        .map(tag => ({ ...tag, selectable: false })),
      ...guide.costTags,
    ],
  };
}
