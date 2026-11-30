#!/usr/bin/env node
// Development: the API server (tsx, restarted on change) plus Vite beside it.
//
//   npm run dev                 live keys, from the browser or DD_API_KEY / DD_APP_KEY
//   npm run dev -- --demo       built-in demo boards
//
// The API listens on DDW_API_PORT (default 4680); Vite proxies /api to it.
// Open the address Vite prints.
import { spawn } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const apiPort = process.env.DDW_API_PORT ?? '4680';
const passThrough = process.argv.slice(2);
const env = { ...process.env, DDW_API_PORT: apiPort, DDW_DEV: '1' };

const children = [];
let stopping = false;

function start(name, args) {
  const child = spawn(process.execPath, args, { cwd: root, env, stdio: 'inherit' });
  child.on('exit', (code, signal) => {
    if (!stopping) {
      console.error(`${name} stopped (${signal ?? `exit code ${code}`}); stopping the rest.`);
      stop(code ?? 1);
    }
  });
  children.push(child);
  return child;
}

function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  for (const child of children) {
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGTERM');
  }
  setTimeout(() => process.exit(code), 1500).unref();
  Promise.all(
    children.map(
      (child) =>
        new Promise((resolve) => {
          if (child.exitCode !== null || child.signalCode !== null) resolve();
          else child.once('exit', resolve);
        }),
    ),
  ).then(() => process.exit(code));
}

start('API server', [
  join(root, 'node_modules', 'tsx', 'dist', 'cli.mjs'),
  'watch',
  '--clear-screen=false',
  join(root, 'src', 'server', 'cli.ts'),
  '--port',
  apiPort,
  '--no-open',
  ...passThrough,
]);
start('Vite', [join(root, 'node_modules', 'vite', 'bin', 'vite.js')]);

process.on('SIGINT', () => stop(0));
process.on('SIGTERM', () => stop(0));
