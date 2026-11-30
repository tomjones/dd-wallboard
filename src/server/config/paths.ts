import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Where dd-wallboard keeps its settings: %APPDATA%\dd-wallboard on Windows,
 * $XDG_CONFIG_HOME/dd-wallboard or ~/.config/dd-wallboard elsewhere (macOS too,
 * which is what most command-line tools do there).
 */
export function configDir(
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
  home: string = homedir(),
): string {
  if (platform === 'win32') {
    const appData = env.APPDATA || join(home, 'AppData', 'Roaming');
    return join(appData, 'dd-wallboard');
  }
  const xdg = env.XDG_CONFIG_HOME;
  if (xdg && xdg.startsWith('/')) return join(xdg, 'dd-wallboard');
  return join(home, '.config', 'dd-wallboard');
}

/** The directory of this module, in the ESM build, under tsx, and inside a CommonJS bundle. */
export function moduleDir(): string {
  try {
    const url = import.meta.url;
    if (url) return dirname(fileURLToPath(url));
  } catch {
    // import.meta is empty inside a CommonJS bundle.
  }
  if (typeof __dirname === 'string') return __dirname;
  return process.cwd();
}

/**
 * The built web app. Next to the server bundle it is ../web (dist/server ->
 * dist/web). Run from source (src/server/...) it is dist/web at the repo root.
 */
export function defaultWebRoot(from: string = moduleDir()): string {
  let dir = from;
  for (let i = 0; i < 3; i++) {
    if (basename(dir) === 'server' && basename(dirname(dir)) === 'src') {
      return join(dirname(dirname(dir)), 'dist', 'web');
    }
    dir = dirname(dir);
  }
  return join(from, '..', 'web');
}

declare const __DDW_VERSION__: string | undefined;

let cachedVersion: string | undefined;

/** The package version: set at build time by esbuild, read from package.json when run from source. */
export function appVersion(): string {
  if (cachedVersion) return cachedVersion;
  if (typeof __DDW_VERSION__ === 'string' && __DDW_VERSION__) {
    cachedVersion = __DDW_VERSION__;
    return cachedVersion;
  }
  let dir = moduleDir();
  for (let i = 0; i < 5; i++) {
    const file = join(dir, 'package.json');
    if (existsSync(file)) {
      try {
        const pkg = JSON.parse(readFileSync(file, 'utf8')) as { name?: string; version?: string };
        if (pkg.name === 'dd-wallboard' && pkg.version) {
          cachedVersion = pkg.version;
          return cachedVersion;
        }
      } catch {
        // Keep looking further up.
      }
    }
    dir = dirname(dir);
  }
  cachedVersion = '0.0.0-dev';
  return cachedVersion;
}
