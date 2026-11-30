#!/usr/bin/env node
// Bundles the npx entry point, src/server/cli.ts, into dist/server/cli.js:
// one ESM file for Node 20+ that needs no packages at run time.
import { chmod, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
const outfile = join(root, 'dist', 'server', 'cli.js');

const result = await build({
  absWorkingDir: root,
  entryPoints: ['src/server/cli.ts'],
  outfile,
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
  banner: { js: '#!/usr/bin/env node' },
  define: { __DDW_VERSION__: JSON.stringify(pkg.version) },
  legalComments: 'none',
  logLevel: 'warning',
  metafile: true,
});

await chmod(outfile, 0o755);
const bytes = Object.values(result.metafile.outputs).reduce((sum, o) => sum + o.bytes, 0);
console.log(`Built dist/server/cli.js (${(bytes / 1024).toFixed(0)} KB, version ${pkg.version})`);
