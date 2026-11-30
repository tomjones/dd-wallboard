import { mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  createEncryptedKeyStore,
  EncryptionUnavailableError,
  type StringCipher,
} from '../../src/desktop/keystore';
import type { StoredKeys } from '../../src/server/types';

const KEYS: StoredKeys = {
  site: 'us5.datadoghq.com',
  apiKey: 'test-api-key-0000',
  appKey: 'test-app-key-1111',
};

/** XORs with a fixed byte and adds a header, so the file is not readable as JSON. */
function fakeCipher(overrides: Partial<StringCipher> & { rotated?: boolean } = {}) {
  const calls = { encrypt: 0, decrypt: 0 };
  const cipher: StringCipher = {
    isAvailable: async () => true,
    encrypt: async (text) => {
      calls.encrypt++;
      return Buffer.concat([
        Buffer.from('ENC1'),
        Buffer.from(Buffer.from(text, 'utf8').map((b) => b ^ 0x5a)),
      ]);
    },
    decrypt: async (data) => {
      calls.decrypt++;
      if (data.subarray(0, 4).toString() !== 'ENC1') throw new Error('bad data');
      const text = Buffer.from(data.subarray(4).map((b) => b ^ 0x5a)).toString('utf8');
      return { text, reEncrypt: overrides.rotated ?? false };
    },
    ...overrides,
  };
  return { cipher, calls };
}

let dir: string;
let file: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'ddw-desktop-keys-'));
  file = join(dir, 'nested', 'desktop-keys.bin');
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe('createEncryptedKeyStore', () => {
  it('loads nothing before anything is saved', async () => {
    const store = createEncryptedKeyStore(file, fakeCipher().cipher);
    expect(await store.load()).toBeUndefined();
  });

  it('round-trips the keys through the cipher', async () => {
    const store = createEncryptedKeyStore(file, fakeCipher().cipher);
    await store.save(KEYS);
    expect(await store.load()).toEqual(KEYS);
  });

  it('never writes a key in plain text', async () => {
    const store = createEncryptedKeyStore(file, fakeCipher().cipher);
    await store.save(KEYS);
    const raw = await readFile(file);
    expect(raw.includes(Buffer.from(KEYS.apiKey))).toBe(false);
    expect(raw.includes(Buffer.from(KEYS.appKey))).toBe(false);
    expect(raw.subarray(0, 4).toString()).toBe('ENC1');
  });

  it.skipIf(process.platform === 'win32')('makes the file readable only by its owner', async () => {
    const store = createEncryptedKeyStore(file, fakeCipher().cipher);
    await store.save(KEYS);
    expect((await stat(file)).mode & 0o777).toBe(0o600);
  });

  it('refuses to save when encryption is unavailable, and says why', async () => {
    const { cipher } = fakeCipher({ isAvailable: async () => false });
    const store = createEncryptedKeyStore(file, cipher);
    const error = await store.save(KEYS).then(
      () => undefined,
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(EncryptionUnavailableError);
    expect((error as Error).message).toMatch(/no encryption/);
    expect((error as Error).message).toMatch(/DD_API_KEY/);
    await expect(stat(file)).rejects.toThrow();
  });

  it('reads as no keys when encryption is unavailable', async () => {
    await createEncryptedKeyStore(file, fakeCipher().cipher).save(KEYS);
    const { cipher, calls } = fakeCipher({ isAvailable: async () => false });
    expect(await createEncryptedKeyStore(file, cipher).load()).toBeUndefined();
    expect(calls.decrypt).toBe(0);
  });

  it('reads a file it cannot decrypt as no keys', async () => {
    await createEncryptedKeyStore(file, fakeCipher().cipher).save(KEYS);
    const { cipher } = fakeCipher({
      decrypt: async () => {
        throw new Error('The data is invalid.');
      },
    });
    expect(await createEncryptedKeyStore(file, cipher).load()).toBeUndefined();
  });

  it('reads damaged or incomplete contents as no keys', async () => {
    const { cipher } = fakeCipher();
    const store = createEncryptedKeyStore(file, cipher);
    await store.save(KEYS);
    for (const text of [
      'not json',
      '[]',
      JSON.stringify({ site: 'example.com', apiKey: 'a', appKey: 'b' }),
      JSON.stringify({ site: 'datadoghq.com', apiKey: '', appKey: 'b' }),
      JSON.stringify({ site: 'datadoghq.com', apiKey: 'a' }),
    ]) {
      await writeFile(file, await cipher.encrypt(text));
      expect(await store.load(), text).toBeUndefined();
    }
    await writeFile(file, Buffer.alloc(0));
    expect(await store.load()).toBeUndefined();
  });

  it('drops anything but the three key fields', async () => {
    const { cipher } = fakeCipher();
    await createEncryptedKeyStore(file, cipher).save(KEYS);
    await writeFile(file, await cipher.encrypt(JSON.stringify({ ...KEYS, extra: 'x' })));
    expect(await createEncryptedKeyStore(file, cipher).load()).toEqual(KEYS);
  });

  it('writes the keys again when the OS asks for re-encryption', async () => {
    const plain = fakeCipher();
    await createEncryptedKeyStore(file, plain.cipher).save(KEYS);
    const rotated = fakeCipher({ rotated: true });
    expect(await createEncryptedKeyStore(file, rotated.cipher).load()).toEqual(KEYS);
    expect(rotated.calls.encrypt).toBe(1);
  });

  it('clear removes the file and is safe to repeat', async () => {
    const store = createEncryptedKeyStore(file, fakeCipher().cipher);
    await store.save(KEYS);
    await store.clear();
    await store.clear();
    expect(await store.load()).toBeUndefined();
  });

  it('leaves no temporary files behind', async () => {
    const store = createEncryptedKeyStore(file, fakeCipher().cipher);
    await store.save(KEYS);
    await store.save({ ...KEYS, site: 'datadoghq.eu' });
    expect(await readdir(join(dir, 'nested'))).toEqual(['desktop-keys.bin']);
    expect((await store.load())?.site).toBe('datadoghq.eu');
  });
});
