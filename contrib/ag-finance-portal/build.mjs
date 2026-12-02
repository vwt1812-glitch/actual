import { copyFile, mkdir } from 'node:fs/promises';

import { build } from 'esbuild';
await mkdir('dist/public', { recursive: true });
await build({
  entryPoints: ['src/server.ts'],
  outfile: 'dist/server.js',
  bundle: true,
  platform: 'node',
  format: 'esm',
  packages: 'external',
});
await build({
  entryPoints: ['frontend/App.tsx'],
  outfile: 'dist/public/app.js',
  bundle: true,
  platform: 'browser',
  format: 'esm',
  minify: true,
});
await copyFile('frontend/index.html', 'dist/public/index.html');
await copyFile('frontend/style.css', 'dist/public/style.css');
