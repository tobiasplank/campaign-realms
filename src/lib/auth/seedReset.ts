/**
 * Login password reset with the recovery seed (server side).
 *
 * The server encapsulates a random secret to the user's public hybrid KEM
 * keys and hands out the recovery seed vault. The browser opens the vault
 * with the seed, decapsulates the secret and sends it back; the seed itself
 * never leaves the browser. The KEM keys live in every vault, unlike the
 * signing keys, which older seed vaults lack.
 *
 * Unknown identifiers get a decoy that is derived from a server secret, so
 * it is stable across requests and indistinguishable from a real account
 * until the seed fails to open it (which looks like a wrong seed).
 */
import { createHash, createHmac, hkdfSync, timingSafeEqual } from 'node:crypto';
import { encapsulateHybrid, deriveHybridKeypair, generateHybridKeypair, serializePrivateKeys, serializePublicKeys } from '../crypto/hybridKem';
import { generateSigningKeypair, serializeSigningPrivateKeys } from '../crypto/signing';
import { bytesToBase64 } from '../crypto/encoding';
import type { HybridEncapsulationCiphertext, HybridPublicKeys } from '../crypto/types';

export const SEED_CHALLENGE_TTL_MS = 5 * 60 * 1000;
export const SEED_CHALLENGE_MAX_ATTEMPTS = 5;
/** Challenges per identifier and hour (real and decoy alike) */
export const SEED_CHALLENGES_PER_HOUR = 5;

export interface SeedRecoveryVault {
  encryptedPrivateKey: string;
  kdfSalt: string;
}

export interface SeedChallengeResponse {
  challengeId: string;
  userId: string;
  vault: SeedRecoveryVault;
  encapsulation: HybridEncapsulationCiphertext;
}

export const normalizeIdentifier = (identifier: string): string => identifier.trim().toLowerCase();

export const sha256Hex = (input: string | Uint8Array): string => createHash('sha256').update(input).digest('hex');

/** Constant-time comparison of two hex digests */
export function digestsEqual(a: string, b: string): boolean {
  const left = Buffer.from(a, 'hex');
  const right = Buffer.from(b, 'hex');
  return left.length === right.length && left.length > 0 && timingSafeEqual(left, right);
}

let decoyCiphertextBytes: number | null = null;

/** Size of an encrypted private key set (AES-GCM adds a 16 byte tag) */
function vaultCiphertextBytes(): number {
  if (decoyCiphertextBytes === null) {
    const sample = { ...serializePrivateKeys(generateHybridKeypair()), ...serializeSigningPrivateKeys(generateSigningKeypair()) };
    decoyCiphertextBytes = new TextEncoder().encode(JSON.stringify(sample)).length + 16;
  }
  return decoyCiphertextBytes;
}

/** HKDF output of any length (one HKDF call yields at most 8160 bytes) */
function expand(key: Buffer, info: string, length: number): Uint8Array {
  const out = new Uint8Array(length);
  for (let offset = 0, block = 0; offset < length; offset += 4096, block += 1) {
    const size = Math.min(4096, length - offset);
    out.set(new Uint8Array(hkdfSync('sha256', key, Buffer.alloc(0), `${info}:${block}`, size)), offset);
  }
  return out;
}

function uuidFromBytes(bytes: Uint8Array): string {
  const b = Uint8Array.from(bytes.slice(0, 16));
  b[6] = (b[6] & 0x0f) | 0x40; // version 4, like the ids of Supabase Auth
  b[8] = (b[8] & 0x3f) | 0x80;
  const hex = Buffer.from(b).toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** Stable fake account data for an identifier without a seed vault */
export async function decoyAccount(serverSecret: string, identifier: string): Promise<{ userId: string; vault: SeedRecoveryVault; publicKeys: HybridPublicKeys }> {
  const key = createHmac('sha256', serverSecret).update(`seed-reset-decoy\0${normalizeIdentifier(identifier)}`).digest();
  const keypair = await deriveHybridKeypair(expand(key, 'kem', 32), 'seed-reset-decoy');
  return {
    userId: uuidFromBytes(expand(key, 'user', 16)),
    vault: {
      encryptedPrivateKey: JSON.stringify({
        ciphertext: bytesToBase64(expand(key, 'ciphertext', vaultCiphertextBytes())),
        iv: bytesToBase64(expand(key, 'iv', 12)),
      }),
      kdfSalt: bytesToBase64(expand(key, 'salt', 32)),
    },
    publicKeys: serializePublicKeys(keypair),
  };
}

/** Secret for the challenge: only the holder of the private KEM keys can recover it */
export async function createSeedSecret(publicKeys: HybridPublicKeys): Promise<{ secretHash: string; encapsulation: HybridEncapsulationCiphertext }> {
  const { sharedSecret, encapsulation } = await encapsulateHybrid(publicKeys);
  return { secretHash: sha256Hex(sharedSecret), encapsulation };
}
