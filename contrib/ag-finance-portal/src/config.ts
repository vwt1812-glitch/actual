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
    costTags: [
      ...config.costTags,
      ...guide.costTags.filter(
        tag => !config.costTags.some(existing => existing.tag === tag.tag),
      ),
    ],
  };
}
