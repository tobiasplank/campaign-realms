/**
 * Campaign Cryptographic Key Hierarchy & Data Encryption
 * - Campaign Master Key (AES-256-GCM) shared across all campaign members
 * - DM Split Key (AES-256-GCM) restricted strictly to Owner, Co-Owner, and DM roles
 * - Live E2EE Message and Secret Payload processing
 */

import { decryptAesGcm, decryptAesGcmUtf8, decryptJson, encryptAesGcm, encryptJson, generateRawAesKey } from './aes';
import { decapsulateHybrid, encapsulateHybrid } from './hybridKem';
import type {
  AesEncryptedPayload,
  HybridEncapsulationCiphertext,
  HybridPrivateKeys,
  HybridPublicKeys,
} from './types';

export interface CampaignKeyHierarchy {
  campaignKey: Uint8Array;
  dmSplitKey: Uint8Array;
}

export interface EncryptedKeyDistributionPackage {
  encapsulation: HybridEncapsulationCiphertext;
  encryptedKey: AesEncryptedPayload;
}

/**
 * Generates the symmetric master keys for a campaign
 */
export function createCampaignKeyHierarchy(): CampaignKeyHierarchy {
  return {
    campaignKey: generateRawAesKey(),
    dmSplitKey: generateRawAesKey(),
  };
}

/**
 * Packages a symmetric campaign key for distribution to an authorized member
 * @deprecated Without AAD binding; campaign keys are distributed with
 * `wrapCampaignKey` (campaignKeys.ts).
 */
export async function encapsulateKeyForMember(
  rawKey: Uint8Array,
  memberPublicKeys: HybridPublicKeys
): Promise<EncryptedKeyDistributionPackage> {
  const { sharedSecret, encapsulation } = await encapsulateHybrid(memberPublicKeys);
  const encryptedKey = await encryptAesGcm(sharedSecret, rawKey);

  return {
    encapsulation,
    encryptedKey,
  };
}

/**
 * Decapsulates a campaign key package received by a member
 * @deprecated Use `unwrapCampaignKey` (campaignKeys.ts).
 */
export async function decapsulateKeyForMember(
  myPrivateKeys: HybridPrivateKeys,
  pkg: EncryptedKeyDistributionPackage
): Promise<Uint8Array> {
  const sharedSecret = await decapsulateHybrid(myPrivateKeys, pkg.encapsulation);
  return await decryptAesGcm(sharedSecret, pkg.encryptedKey);
}

/**
 * Encrypts a chat message, dice roll or handout with the Campaign Master Key
 */
export async function encryptCampaignMessage(
  campaignKey: Uint8Array,
  content: string | object
): Promise<{ ciphertext: string; iv: string }> {
  const payload = await encryptJson(campaignKey, content);
  return {
    ciphertext: payload.ciphertext,
    iv: payload.iv,
  };
}

/**
 * Decrypts a campaign message with the Campaign Master Key
 */
export async function decryptCampaignMessage<T = unknown>(
  campaignKey: Uint8Array,
  ciphertext: string,
  iv: string
): Promise<T> {
  return await decryptJson<T>(campaignKey, { ciphertext, iv });
}

/**
 * Encrypts a DM-only secret note or monster stat block with the DMSplitKey
 */
export async function encryptCampaignSecret(
  dmSplitKey: Uint8Array,
  secretContent: string | object
): Promise<{ ciphertext: string; iv: string }> {
  const payload = await encryptJson(dmSplitKey, secretContent);
  return {
    ciphertext: payload.ciphertext,
    iv: payload.iv,
  };
}

/**
 * Decrypts a DM secret with the DMSplitKey
 */
export async function decryptCampaignSecret<T = unknown>(
  dmSplitKey: Uint8Array,
  ciphertext: string,
  iv: string
): Promise<T> {
  return await decryptJson<T>(dmSplitKey, { ciphertext, iv });
}
