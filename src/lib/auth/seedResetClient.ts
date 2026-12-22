/**
 * Browser side of the login password reset with the recovery seed (see
 * src/lib/auth/seedReset.ts). The seed opens the vault locally; only the
 * decapsulated challenge secret goes to the server.
 */
import { apiFetch } from '../api/request';
import { openVaultRecord } from '../crypto/vault';
import { base64ToBytes, bytesToBase64 } from '../crypto/encoding';
import { decapsulateHybrid } from '../crypto/hybridKem';
import { deriveVaultKeyFromMnemonic, verifyRecoveryMnemonic } from '../crypto/recoverySeed';
import type { HybridPrivateKeys } from '../crypto/types';
import { bool, looseObject, obj, parseWire, str } from '../api/wire';

export interface PreparedSeedReset {
  challengeId: string;
  userId: string;
  proof: string;
  privateKeys: HybridPrivateKeys;
}

export class SeedResetError extends Error {
  constructor(readonly code: string) {
    super(`Seed reset: ${code}`);
  }
}

async function postJson(url: string, body: unknown): Promise<{ status: number; data: unknown }> {
  const response = await apiFetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data: unknown = await response.json().catch(() => ({}));
  return { status: response.status, data };
}

/** The server's error code, or `fallback` */
const errorCodeOf = (data: unknown, fallback: string): string => parseWire(looseObject({ error: str }), data)?.error || fallback;

const parseChallenge = looseObject({
  challengeId: str,
  userId: str,
  vault: obj({ encryptedPrivateKey: str, kdfSalt: str }),
  encapsulation: obj({ ephemeralX25519PublicKey: str, mlkemCiphertext: str }),
});

export const normalizeMnemonic = (mnemonic: string): string => mnemonic.trim().toLowerCase().split(/\s+/).join(' ');

/** Fetches the challenge and answers it with the seed */
export async function prepareSeedReset(identifier: string, mnemonic: string): Promise<PreparedSeedReset> {
  const words = normalizeMnemonic(mnemonic);
  if (!verifyRecoveryMnemonic(words)) throw new SeedResetError('wrongSeed');
  const { status, data } = await postJson('/api/auth/seed-reset/challenge', { identifier });
  if (status !== 200) throw new SeedResetError(errorCodeOf(data, 'serverError'));
  const challenge = parseWire(parseChallenge, data);
  if (!challenge) throw new SeedResetError('serverError');

  let privateKeys: HybridPrivateKeys;
  try {
    const vaultKey = await deriveVaultKeyFromMnemonic(words, '', base64ToBytes(challenge.vault.kdfSalt));
    privateKeys = await openVaultRecord(vaultKey, challenge.vault.encryptedPrivateKey);
  } catch {
    // Wrong seed, or an identifier without account: both look the same
    throw new SeedResetError('wrongSeed');
  }
  const secret = await decapsulateHybrid(privateKeys, challenge.encapsulation);
  return { challengeId: challenge.challengeId, userId: challenge.userId, proof: bytesToBase64(secret), privateKeys };
}

/** Sets the new login password; throws "mfaRequired" when a second factor is needed */
export async function completeSeedReset(prepared: PreparedSeedReset, password: string, confirmPassword: string, mfaCode?: string): Promise<void> {
  const { status, data } = await postJson('/api/auth/seed-reset/complete', {
    challengeId: prepared.challengeId,
    proof: prepared.proof,
    password,
    confirmPassword,
    mfaCode: mfaCode || undefined,
  });
  if (status !== 200 || !parseWire(looseObject({ success: bool }), data)?.success) throw new SeedResetError(errorCodeOf(data, 'serverError'));
}
