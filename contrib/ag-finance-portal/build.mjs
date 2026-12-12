import { createHash } from 'node:crypto';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, relative, resolve } from 'node:path';

import { build } from 'esbuild';
const output = resolve(process.env.PORTAL_BUILD_DIR || 'dist');
if (relative(process.cwd(), output).startsWith('..')) {
  throw new Error('Build-Verzeichnis muss im Portal liegen');
}
await mkdir(join(output, 'public'), { recursive: true });
await build({
  entryPoints: ['src/server.ts'],
  outfile: join(output, 'server.js'),
  bundle: true,
  platform: 'node',
  format: 'esm',
  packages: 'external',
});
await build({
  entryPoints: ['frontend/App.tsx'],
  outfile: join(output, 'public/app.js'),
  bundle: true,
  platform: 'browser',
  format: 'esm',
  minify: true,
});
await copyFile('frontend/style.css', join(output, 'public/style.css'));
let html = await readFile('frontend/index.html', 'utf8');
for (const name of ['app.js', 'style.css']) {
  const hash = createHash('sha256')
    .update(await readFile(join(output, 'public', name)))
    .digest('hex')
    .slice(0, 16);
  html = html.replace(`/${name}`, `/${name}?v=${hash}`);
}
await writeFile(join(output, 'public/index.html'), html);
