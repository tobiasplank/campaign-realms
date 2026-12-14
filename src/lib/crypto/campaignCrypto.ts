/**
 * Campaign messages (chat, rolls, log details, encounter titles) encrypted
 * with a campaign key. Key distribution lives in campaignKeys.ts; the old
 * key hierarchy and DM split key helpers were removed with the legacy crypto
 * routes (audit WP-04).
 */

import { decryptJson, encryptJson } from './aes';

/**
 * Encrypts a chat message, dice roll or handout with the campaign key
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
 * Decrypts a campaign message with the campaign key
 */
export async function decryptCampaignMessage<T = unknown>(
  campaignKey: Uint8Array,
  ciphertext: string,
  iv: string
): Promise<T> {
  return await decryptJson<T>(campaignKey, { ciphertext, iv });
}
