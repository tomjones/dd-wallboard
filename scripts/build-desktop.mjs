#!/usr/bin/env node
// Bundles the Electron main process and preload script into dist/desktop as
// CommonJS. Run "npm run build" first: the app serves dist/web.
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));

if (!existsSync(join(root, 'dist', 'web', 'index.html'))) {
  console.warn('Warning: dist/web/index.html is missing. Run "npm run build" before packaging.');
}

const common = {
  absWorkingDir: root,
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  external: ['electron'],
  // import.meta is empty in CommonJS; the server's path helpers fall back to __dirname.
  define: { __DDW_VERSION__: JSON.stringify(pkg.version), 'import.meta.url': 'undefined' },
  legalComments: 'none',
  logLevel: 'warning',
  metafile: true,
};

const results = await Promise.all([
  build({ ...common, entryPoints: ['src/desktop/main.ts'], outfile: 'dist/desktop/main.cjs' }),
  build({
    ...common,
    entryPoints: ['src/desktop/preload.ts'],
    outfile: 'dist/desktop/preload.cjs',
    // A sandboxed preload may only require electron and a few Node shims.
    platform: 'browser',
  }),
]);

for (const result of results) {
  for (const [file, output] of Object.entries(result.metafile.outputs)) {
    console.log(`Built ${file} (${(output.bytes / 1024).toFixed(0)} KB, version ${pkg.version})`);
  }
}
