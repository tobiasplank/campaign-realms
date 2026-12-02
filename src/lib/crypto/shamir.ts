/**
 * Campaign-Granular Social Recovery Engine
 * Implements Shamir's Secret Sharing over GF(256)
 * Splits user recovery secrets across trusted campaign members.
 */

import { combine, split } from 'shamir-secret-sharing';
import { decryptAesGcm, encryptAesGcm } from './aes';
import { base64ToBytes, bytesToBase64 } from './encoding';
import { decapsulateHybrid, encapsulateHybrid } from './hybridKem';
import type {
  HybridEncapsulationCiphertext,
  HybridPrivateKeys,
  HybridPublicKeys,
} from './types';

export const MIN_SOCIAL_RECOVERY_PARTICIPANTS = 4;
export const DEFAULT_SOCIAL_RECOVERY_PERCENTAGE = 60;

export interface CampaignThresholdCalculation {
  totalParticipants: number;
  minParticipantsRequired: number;
  isEligible: boolean;
  totalTrusteesN: number;
  thresholdK: number;
  thresholdPercentage: number;
}

/**
 * Calculates the required recovery threshold (k-of-n) based on campaign size.
 * Minimum participants: 4 (user + 3 trustees).
 * Below 4 participants, threshold cryptography cannot safely protect against single-point-of-failure or rogue trustee attacks.
 * Threshold is calculated using a defined percentage (default: 60% qualified majority).
 */
export function calculateCampaignThreshold(
  totalParticipantsIncludingDm: number,
  percentage: number = DEFAULT_SOCIAL_RECOVERY_PERCENTAGE
): CampaignThresholdCalculation {
  const total = Math.max(0, Math.floor(totalParticipantsIncludingDm));
  const isEligible = total >= MIN_SOCIAL_RECOVERY_PARTICIPANTS;
  const totalTrusteesN = Math.max(0, total - 1);

  let thresholdK = 0;
  if (isEligible && totalTrusteesN >= 3) {
    const rawThreshold = Math.ceil((totalTrusteesN * percentage) / 100);
    thresholdK = Math.max(2, Math.min(totalTrusteesN, rawThreshold));
  }

  return {
    totalParticipants: total,
    minParticipantsRequired: MIN_SOCIAL_RECOVERY_PARTICIPANTS,
    isEligible,
    totalTrusteesN,
    thresholdK,
    thresholdPercentage: percentage,
  };
}

export interface EncryptedTrusteeShard {
  trusteeUserId: string;
  encryptedShardPayload: {
    ciphertext: string;
    iv: string;
  };
  encapsulation: HybridEncapsulationCiphertext;
}

/**
 * Splits a recovery secret (e.g. 32-byte vault key) into N shards with threshold K
 */
export async function splitSecretIntoShards(
  secret: Uint8Array,
  totalShardsN: number = 5,
  thresholdK: number = 3
): Promise<Uint8Array[]> {
  if (thresholdK > totalShardsN || thresholdK < 2) {
    throw new Error('Invalid threshold parameters: must satisfy 2 <= thresholdK <= totalShardsN');
  }
  return await split(secret, totalShardsN, thresholdK);
}

/**
 * Combines K shards to reconstruct the original recovery secret
 */
export async function combineShardsToSecret(shards: Uint8Array[]): Promise<Uint8Array> {
  return await combine(shards);
}

/**
 * Encrypts a raw shard for a specific trustee using the trustee's hybrid public key
 */
export async function encryptShardForTrustee(
  rawShard: Uint8Array,
  trusteePublicKeys: HybridPublicKeys
): Promise<{
  encryptedShardPayload: { ciphertext: string; iv: string };
  encapsulation: HybridEncapsulationCiphertext;
}> {
  const { sharedSecret, encapsulation } = await encapsulateHybrid(trusteePublicKeys);
  const encryptedPayload = await encryptAesGcm(sharedSecret, rawShard);

  return {
    encryptedShardPayload: {
      ciphertext: encryptedPayload.ciphertext,
      iv: encryptedPayload.iv,
    },
    encapsulation,
  };
}

/**
 * Decrypts a received shard using the trustee's hybrid private key
 */
export async function decryptShardByTrustee(
  trusteePrivateKeys: HybridPrivateKeys,
  encryptedShardPayload: { ciphertext: string; iv: string },
  encapsulation: HybridEncapsulationCiphertext
): Promise<Uint8Array> {
  const sharedSecret = await decapsulateHybrid(trusteePrivateKeys, encapsulation);
  return await decryptAesGcm(sharedSecret, encryptedShardPayload);
}
