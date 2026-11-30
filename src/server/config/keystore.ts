import { chmod, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { DatadogSite } from '../../shared/model';
import type { KeyStore, StoredKeys } from '../types';
import { configDir } from './paths';

export const DATADOG_SITES: readonly DatadogSite[] = [
  'datadoghq.com',
  'us3.datadoghq.com',
  'us5.datadoghq.com',
  'datadoghq.eu',
  'ap1.datadoghq.com',
  'ap2.datadoghq.com',
  'ddog-gov.com',
];

export function isDatadogSite(value: unknown): value is DatadogSite {
  return typeof value === 'string' && (DATADOG_SITES as readonly string[]).includes(value);
}

/**
 * Accepts the forms people paste for a site: "us5.datadoghq.com",
 * "https://us5.datadoghq.com", "app.datadoghq.eu", "api.datadoghq.com/".
 */
export function normalizeSite(value: string | undefined): DatadogSite | undefined {
  if (!value) return undefined;
  let site = value.trim().toLowerCase();
  site = site.replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  site = site.replace(/^(app|api)\./, '');
  if (site === 'us1.datadoghq.com') site = 'datadoghq.com';
  return isDatadogSite(site) ? site : undefined;
}

const FILE_NAME = 'keys.json';

/**
 * Keeps the keys in a JSON file in the user's config directory. The directory
 * is mode 0700 and the file 0600, so only the user can read them. (Windows
 * ignores the modes; %APPDATA% is already private to the user.)
 */
export function createFileKeyStore(
  dir: string = configDir(),
): KeyStore & { readonly file: string } {
  const file = join(dir, FILE_NAME);
  return {
    file,
    async load() {
      let text: string;
      try {
        text = await readFile(file, 'utf8');
      } catch {
        return undefined;
      }
      try {
        const data = JSON.parse(text) as Partial<StoredKeys>;
        if (
          isDatadogSite(data.site) &&
          typeof data.apiKey === 'string' &&
          data.apiKey &&
          typeof data.appKey === 'string' &&
          data.appKey
        ) {
          return { site: data.site, apiKey: data.apiKey, appKey: data.appKey };
        }
      } catch {
        // A damaged file reads as "no keys"; connecting again rewrites it.
      }
      return undefined;
    },
    async save(keys) {
      await mkdir(dir, { recursive: true, mode: 0o700 });
      await chmod(dir, 0o700).catch(() => undefined);
      const temp = join(dir, `.${FILE_NAME}.${process.pid}.${Date.now()}.tmp`);
      const body = `${JSON.stringify({ site: keys.site, apiKey: keys.apiKey, appKey: keys.appKey }, null, 2)}\n`;
      try {
        await writeFile(temp, body, { mode: 0o600, flag: 'wx' });
        await chmod(temp, 0o600).catch(() => undefined);
        await rename(temp, file);
      } catch (error) {
        await rm(temp, { force: true }).catch(() => undefined);
        throw error;
      }
    },
    async clear() {
      await rm(file, { force: true });
    },
  };
}

/** A store that keeps nothing between runs. Tests and --demo-only setups use it. */
export function createMemoryKeyStore(initial?: StoredKeys): KeyStore {
  let keys = initial;
  return {
    async load() {
      return keys;
    },
    async save(next) {
      keys = { ...next };
    },
    async clear() {
      keys = undefined;
    },
  };
}

export type EnvKeys = { ok: true; keys: StoredKeys } | { ok: false; message: string } | undefined;

/**
 * DD_API_KEY + DD_APP_KEY (+ DD_SITE, default datadoghq.com) from the
 * environment. Undefined when either key is unset. DD_APPLICATION_KEY is
 * accepted too, since Datadog's own tools use that name.
 */
export function keysFromEnv(env: NodeJS.ProcessEnv = process.env): EnvKeys {
  const apiKey = env.DD_API_KEY?.trim();
  const appKey = (env.DD_APP_KEY ?? env.DD_APPLICATION_KEY)?.trim();
  if (!apiKey || !appKey) return undefined;
  const raw = env.DD_SITE?.trim();
  const site = raw ? normalizeSite(raw) : 'datadoghq.com';
  if (!site) {
    return {
      ok: false,
      message: `DD_SITE is set to "${raw}", which is not a Datadog site. Use one of: ${DATADOG_SITES.join(', ')}.`,
    };
  }
  return { ok: true, keys: { site, apiKey, appKey } };
}
