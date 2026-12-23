/**
 * Key Derivation Functions (KDF)
 * - HKDF-SHA256 (for Hybrid Post-Quantum combiner)
 * - Argon2id (for password-derived Vault keys)
 * - PBKDF2 (only to open old vaults, see deriveLegacyVaultKey)
 */

import { argon2id } from 'hash-wasm';
import { toBufferSource, utf8ToBytes } from './encoding';

const HKDF_ALGORITHM = 'HKDF';
const SHA256 = 'SHA-256';

/**
 * Combines multiple shared secrets or derives symmetric keys via HKDF-SHA256
 */
export async function hkdfSha256(
  ikm: Uint8Array,
  salt: Uint8Array,
  info: Uint8Array,
  outputLengthBytes: number = 32
): Promise<Uint8Array> {
  const importedKey = await crypto.subtle.importKey('raw', toBufferSource(ikm), HKDF_ALGORITHM, false, ['deriveBits']);

  const derivedBits = await crypto.subtle.deriveBits(
    {
      name: HKDF_ALGORITHM,
      hash: SHA256,
      salt: salt.length > 0 ? toBufferSource(salt) : new Uint8Array(32),
      info: toBufferSource(info),
    },
    importedKey,
    outputLengthBytes * 8
  );

  return new Uint8Array(derivedBits);
}

/**
 * Combines classical (X25519) and post-quantum (ML-KEM-768) shared secrets
 * Equation from Plan 005:
 * SessionKey = HKDF(SharedSecret_X25519 || SharedSecret_ML-KEM-768)
 */
export async function combineHybridSecrets(
  x25519Secret: Uint8Array,
  mlkemSecret: Uint8Array,
  contextInfo: string = 'CampaignRealms-Hybrid-KEM-v1'
): Promise<Uint8Array> {
  const combinedIkm = new Uint8Array(x25519Secret.length + mlkemSecret.length);
  combinedIkm.set(x25519Secret, 0);
  combinedIkm.set(mlkemSecret, x25519Secret.length);

  const salt = new Uint8Array(32); // fixed zero-salt per RFC 5869 when no specific salt is required
  const infoBytes = utf8ToBytes(contextInfo);

  return await hkdfSha256(combinedIkm, salt, infoBytes, 32);
}

/** The device can't run Argon2id (too little memory, or WebAssembly blocked) */
export class KdfUnavailableError extends Error {
  constructor() {
    super('Argon2id is not available');
    this.name = 'KdfUnavailableError';
  }
}

/**
 * Derives a 256-bit symmetric vault key from a user password using Argon2id.
 * A failure is reported, never answered with a key of another method: such a
 * vault would not open on other devices (audit 2a, A2-F-2).
 */
export async function deriveVaultKeyArgon2id(
  password: string,
  salt: Uint8Array,
  iterations: number = 3,
  memorySizeKb: number = 65536 // 64 MB
): Promise<Uint8Array> {
  try {
    return await argon2id({
      password,
      salt,
      iterations,
      memorySize: memorySizeKb,
      hashLength: 32,
      parallelism: 1,
      outputType: 'binary',
    });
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
  const derivedBits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: toBufferSource(salt), iterations: 100000, hash: SHA256 }, keyMaterial, 256);
  return new Uint8Array(derivedBits);
}
