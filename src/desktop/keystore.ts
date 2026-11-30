import { chmod, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join, basename } from 'node:path';
import { isDatadogSite } from '../server/config/keystore';
import type { KeyStore, StoredKeys } from '../server/types';

/**
 * The operating system's string encryption. In the app this is Electron's
 * safeStorage, which uses DPAPI on Windows; tests pass a fake.
 */
export interface StringCipher {
  isAvailable(): Promise<boolean>;
  encrypt(plainText: string): Promise<Buffer>;
  /** `reEncrypt` is true when the OS rotated its key and the data should be written again. */
  decrypt(data: Buffer): Promise<{ text: string; reEncrypt: boolean }>;
}

export const ENCRYPTION_UNAVAILABLE_MESSAGE =
  'this computer offers no encryption for saved passwords, and dd-wallboard will not store keys unencrypted. Set DD_API_KEY, DD_APP_KEY and DD_SITE as environment variables and restart the app.';

export class EncryptionUnavailableError extends Error {
  constructor() {
    super(ENCRYPTION_UNAVAILABLE_MESSAGE);
    this.name = 'EncryptionUnavailableError';
  }
}

/**
 * Keeps the keys in one file, encrypted with `cipher`. A missing, damaged or
 * undecryptable file reads as "no keys"; connecting again rewrites it.
 */
export function createEncryptedKeyStore(
  file: string,
  cipher: StringCipher,
): KeyStore & { readonly file: string } {
  const dir = dirname(file);

  async function write(keys: StoredKeys): Promise<void> {
    const plain = JSON.stringify({ site: keys.site, apiKey: keys.apiKey, appKey: keys.appKey });
    const data = await cipher.encrypt(plain);
    await mkdir(dir, { recursive: true, mode: 0o700 });
    const temp = join(dir, `.${basename(file)}.${process.pid}.${Date.now()}.tmp`);
    try {
      await writeFile(temp, data, { mode: 0o600, flag: 'wx' });
      await chmod(temp, 0o600).catch(() => undefined);
      await rename(temp, file);
    } catch (error) {
      await rm(temp, { force: true }).catch(() => undefined);
      throw error;
    }
  }

  return {
    file,
    async load() {
      let data: Buffer;
      try {
        data = await readFile(file);
      } catch {
        return undefined;
      }
      if (data.length === 0 || !(await cipher.isAvailable())) return undefined;
      let decrypted: { text: string; reEncrypt: boolean };
      try {
        decrypted = await cipher.decrypt(data);
      } catch {
        // Encrypted by another Windows account or a reinstalled system.
        return undefined;
      }
      const keys = parseKeys(decrypted.text);
      if (keys && decrypted.reEncrypt) await write(keys).catch(() => undefined);
      return keys;
    },
    async save(keys) {
      if (!(await cipher.isAvailable())) throw new EncryptionUnavailableError();
      await write(keys);
    },
    async clear() {
      await rm(file, { force: true });
    },
  };
}

function parseKeys(text: string): StoredKeys | undefined {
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
    // Not JSON: treated as no keys.
  }
  return undefined;
}
