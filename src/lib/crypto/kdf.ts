/**
 * HKDF-SHA256: keys from other keys and the hybrid post-quantum combiner.
 * Keys from passwords stand in `vaultKdf.ts`.
 */

import { toBufferSource, utf8ToBytes } from './encoding';

/** Length of a vault key from a password */
export const ARGON2_KEY_BYTES = 32;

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
