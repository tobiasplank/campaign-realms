/**
 * Vault keys from passwords
 * - Argon2id, beside the page (`kdf.worker.ts`, package S5 of
 *   documentation/20261223_audit_2a_fixplan.md, finding A2-P-9)
 * - PBKDF2 (only to open old vaults, see deriveLegacyVaultKey)
 */
import { toBufferSource, utf8ToBytes } from './encoding';
import { ARGON2_KEY_BYTES } from './kdf';
import { workerCalls } from './workerCalls';

/** The device can't run Argon2id (too little memory, or WebAssembly blocked) */
export class KdfUnavailableError extends Error {
  constructor() {
    super('Argon2id is not available');
    this.name = 'KdfUnavailableError';
  }
}

const beside = workerCalls(() => new Worker(new URL('./kdf.worker.ts', import.meta.url), { type: 'module' }));
/** Derivations that wait for the worker */
let deriving = 0;

/**
 * Derives a 256-bit symmetric vault key from a user password using Argon2id.
 * A failure is reported, never answered with a key of another method: such a
 * vault would not open on other devices (audit 2a, A2-F-2). Runs in a worker,
 * so the page doesn't stop; where that fails, the page tries it itself.
 */
export async function deriveVaultKeyArgon2id(
  password: string,
  salt: Uint8Array,
  iterations: number = 3,
  memorySizeKb: number = 65536 // 64 MB
): Promise<Uint8Array> {
  // Argon2id refuses it, which says nothing about the device
  if (password === '') throw new Error('Empty password');
  const input = { password, salt, iterations, memorySizeKb };
  if (beside.usable()) {
    deriving += 1;
    const key = await beside.call(input).catch(() => null);
    deriving -= 1;
    // The worker keeps its 64 MB as long as it runs
    if (deriving === 0) beside.stop();
    if (key instanceof Uint8Array && key.length === ARGON2_KEY_BYTES) return key;
  }
  // The calculation is large and seldom needed; not loading it says nothing about the device
  const { argon2Key } = await import('./argon2');
  try {
    return await argon2Key(input);
  } catch {
    throw new KdfUnavailableError();
  }
}

/**
 * The key of vaults written before 2026-12-23 on devices where Argon2id
 * failed. Only opens such a vault once more, so nobody is locked out; no
 * vault is ever written with it.
 */
export async function deriveLegacyVaultKey(password: string, salt: Uint8Array): Promise<Uint8Array> {
  const keyMaterial = await crypto.subtle.importKey('raw', toBufferSource(utf8ToBytes(password)), { name: 'PBKDF2' }, false, ['deriveBits']);
  const derivedBits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: toBufferSource(salt), iterations: 100000, hash: 'SHA-256' }, keyMaterial, 256);
  return new Uint8Array(derivedBits);
}
