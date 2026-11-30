import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { dashboardIdFrom, parseArgs, UsageError } from '../../src/server/config/cli-options';
import { createFileKeyStore, keysFromEnv, normalizeSite } from '../../src/server/config/keystore';
import { appVersion, configDir, defaultWebRoot } from '../../src/server/config/paths';
import { API_KEY, APP_KEY } from './helpers';

const dirs: string[] = [];
async function tempDir() {
  const dir = await mkdtemp(join(tmpdir(), 'ddw-test-'));
  dirs.push(dir);
  return dir;
}
afterEach(async () => {
  for (const dir of dirs.splice(0)) await rm(dir, { recursive: true, force: true });
});

describe('file key store', () => {
  it('writes the file 0600 in a 0700 directory and reads it back', async () => {
    const dir = join(await tempDir(), 'dd-wallboard');
    const store = createFileKeyStore(dir);
    expect(await store.load()).toBeUndefined();
    await store.save({ site: 'datadoghq.eu', apiKey: API_KEY, appKey: APP_KEY });
    if (process.platform !== 'win32') {
      expect((await stat(dir)).mode & 0o777).toBe(0o700);
      expect((await stat(store.file)).mode & 0o777).toBe(0o600);
    }
    expect(await store.load()).toEqual({ site: 'datadoghq.eu', apiKey: API_KEY, appKey: APP_KEY });
    await store.save({ site: 'us5.datadoghq.com', apiKey: API_KEY, appKey: APP_KEY });
    expect((await store.load())?.site).toBe('us5.datadoghq.com');
    if (process.platform !== 'win32') {
      expect((await stat(store.file)).mode & 0o777).toBe(0o600);
    }
    await store.clear();
    expect(await store.load()).toBeUndefined();
    await store.clear();
  });

  it('reads a damaged file as no keys', async () => {
    const dir = await tempDir();
    const store = createFileKeyStore(dir);
    await writeFile(store.file, '{not json');
    expect(await store.load()).toBeUndefined();
    await writeFile(store.file, JSON.stringify({ site: 'example.com', apiKey: 'x', appKey: 'y' }));
    expect(await store.load()).toBeUndefined();
    expect(await readFile(store.file, 'utf8')).toContain('example.com');
  });
});

describe('config directory', () => {
  it('follows each platform', () => {
    expect(configDir({}, 'linux', '/home/ana')).toBe('/home/ana/.config/dd-wallboard');
    expect(configDir({ XDG_CONFIG_HOME: '/cfg' }, 'linux', '/home/ana')).toBe('/cfg/dd-wallboard');
    expect(configDir({ XDG_CONFIG_HOME: 'relative' }, 'linux', '/home/ana')).toBe(
      '/home/ana/.config/dd-wallboard',
    );
    expect(configDir({}, 'darwin', '/Users/ana')).toBe('/Users/ana/.config/dd-wallboard');
    expect(configDir({ APPDATA: 'C:\\Users\\ana\\AppData\\Roaming' }, 'win32', '/x')).toMatch(
      /AppData.Roaming.dd-wallboard$/,
    );
  });

  it('finds the built web app next to the bundle and from source', () => {
    expect(defaultWebRoot('/app/dist/server')).toBe('/app/dist/web');
    expect(defaultWebRoot('/repo/src/server/config')).toBe('/repo/dist/web');
  });

  it('reads the version from package.json when run from source', () => {
    expect(appVersion()).toMatch(/^\d+\.\d+\.\d+/);
  });
});

describe('environment keys', () => {
  it('needs both keys and defaults the site', () => {
    expect(keysFromEnv({ DD_API_KEY: API_KEY })).toBeUndefined();
    expect(keysFromEnv({ DD_API_KEY: API_KEY, DD_APP_KEY: APP_KEY })).toEqual({
      ok: true,
      keys: { site: 'datadoghq.com', apiKey: API_KEY, appKey: APP_KEY },
    });
    expect(
      keysFromEnv({
        DD_API_KEY: API_KEY,
        DD_APP_KEY: APP_KEY,
        DD_SITE: 'https://app.datadoghq.eu/',
      }),
    ).toMatchObject({ ok: true, keys: { site: 'datadoghq.eu' } });
    const bad = keysFromEnv({ DD_API_KEY: API_KEY, DD_APP_KEY: APP_KEY, DD_SITE: 'example.com' });
    expect(bad).toMatchObject({ ok: false });
    expect(JSON.stringify(bad)).not.toContain(API_KEY);
  });

  it('accepts the site forms people paste', () => {
    expect(normalizeSite('us5.datadoghq.com')).toBe('us5.datadoghq.com');
    expect(normalizeSite('API.US3.DATADOGHQ.COM')).toBe('us3.datadoghq.com');
    expect(normalizeSite('us1.datadoghq.com')).toBe('datadoghq.com');
    expect(normalizeSite('datadog.com')).toBeUndefined();
  });
});

describe('command line', () => {
  it('reads every flag', () => {
    const o = parseArgs([
      '--port',
      '4800',
      '--host=0.0.0.0',
      '--demo',
      '--dashboard',
      'https://app.datadoghq.com/dashboard/abc-def-ghi/checkout?from_ts=1&live=true',
      '--timeframe',
      '4h',
      '--theme=light',
      '--no-open',
    ]);
    expect(o).toMatchObject({
      port: 4800,
      portGiven: true,
      host: '0.0.0.0',
      demo: true,
      open: false,
      launch: { dashboardId: 'abc-def-ghi', timeframe: '4h', theme: 'light' },
    });
    expect(parseArgs([])).toMatchObject({ port: 4680, open: true, demo: false, launch: {} });
    expect(parseArgs(['--help']).help).toBe(true);
    expect(parseArgs(['--version']).version).toBe(true);
  });

  it('explains bad flags', () => {
    expect(() => parseArgs(['--port', 'abc'])).toThrow(UsageError);
    expect(() => parseArgs(['--port', '70000'])).toThrow(/0 to 65535/);
    expect(() => parseArgs(['--timeframe', '5m'])).toThrow(/15m, 1h/);
    expect(() => parseArgs(['--theme', 'blue'])).toThrow(/dark, light or system/);
    expect(() => parseArgs(['--port'])).toThrow(/needs a value/);
    expect(() => parseArgs(['--colour'])).toThrow(/Unknown option --colour/);
  });

  it('takes a dashboard id or URL', () => {
    expect(dashboardIdFrom('abc-def-ghi')).toBe('abc-def-ghi');
    expect(dashboardIdFrom('https://us5.datadoghq.com/dashboard/x1y-2z3-q4r')).toBe('x1y-2z3-q4r');
    expect(() => dashboardIdFrom('https://example.com/nothing')).toThrow(
      /not a Datadog dashboard URL/,
    );
    expect(() => dashboardIdFrom('a b')).toThrow(/not a dashboard id/);
  });
});
