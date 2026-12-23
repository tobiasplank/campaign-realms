import { afterEach, describe, expect, it, vi } from 'vitest';

const kdf = vi.hoisted(() => ({ broken: false }));
vi.mock('hash-wasm', async (original) => {
  const real = await original<typeof import('hash-wasm')>();
  return {
    ...real,
    argon2id: (options: Parameters<typeof real.argon2id>[0]) => {
      if (kdf.broken) return Promise.reject(new RangeError('out of memory'));
      return real.argon2id({ ...options, memorySize: 64 });
    },
  };
});

import { encryptJson } from '../aes';
import { bytesToBase64 } from '../encoding';
import { deriveLegacyVaultKey } from '../vaultKdf';
import { isKdfUnavailable, openPasswordVault, reencryptPasswordVault } from '../vault';

const keys = { x25519PrivateKey: 'eA==', mlkemSecretKey: 'eQ==' };
const PASSWORD = 'Vault-password-123456';

/** A vault as devices without Argon2id wrote it before 2026-12-23 */
async function legacyVault() {
  const salt = new Uint8Array(32).fill(7);
  const sealed = await encryptJson(await deriveLegacyVaultKey(PASSWORD, salt), keys);
  return { encryptedPrivateKey: JSON.stringify(sealed), kdfSalt: bytesToBase64(salt), iterations: 3 };
}

afterEach(() => {
  kdf.broken = false;
});

describe('password vault without Argon2id', () => {
  it('writes no vault instead of one with a weaker key', async () => {
    kdf.broken = true;
    const failure = await reencryptPasswordVault(PASSWORD, keys).catch((err: unknown) => err);
    expect(isKdfUnavailable(failure)).toBe(true);
  });

  it('names the device, not the password, when a vault cannot be opened', async () => {
    const vault = await reencryptPasswordVault(PASSWORD, keys);
    kdf.broken = true;
    const failure = await openPasswordVault(PASSWORD, vault).catch((err: unknown) => err);
    expect(isKdfUnavailable(failure)).toBe(true);
  });

  it('opens a normal vault and refuses a wrong password', async () => {
    const vault = await reencryptPasswordVault(PASSWORD, keys);
    expect(await openPasswordVault(PASSWORD, vault)).toEqual({ privateKeys: keys, legacy: false });
    const failure = await openPasswordVault('another-password', vault).catch((err: unknown) => err);
    expect(failure).toBeInstanceOf(Error);
    expect(isKdfUnavailable(failure)).toBe(false);
  });

  it('still opens vaults of the old fallback, on every device, and marks them', async () => {
    const vault = await legacyVault();
    expect(await openPasswordVault(PASSWORD, vault)).toEqual({ privateKeys: keys, legacy: true });
    kdf.broken = true;
    expect(await openPasswordVault(PASSWORD, vault)).toEqual({ privateKeys: keys, legacy: true });
  });
});
