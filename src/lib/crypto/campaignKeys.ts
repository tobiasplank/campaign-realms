/**
 * Campaign and DM keys (plan section 6.3, phase 8a).
 *
 * Every campaign has a campaign key (all members) and a DM key (owner,
 * co-owner, DM), each with a version. A key is handed to a member as a
 * hybrid-wrapped copy in `campaign_keys` (1181 bytes), bound by AAD to
 * campaign, kind, version and recipient, so the server can't move a copy to
 * another member, campaign or version.
 *
 * `campaigns.<kind>_key_check` holds a hash of the key, set by the DM role
 * that created the version. A member checks every unwrapped key against it,
 * which catches a member handing out a wrong key. (A malicious server could
 * replace both; key fingerprints in a later phase cover that.)
 *
 * The DM key is a seed. The hybrid keypair derived from it (`deriveDmKeypair`)
 * has its public half on `campaigns`, so players can wrap their sheet key for
 * the DM roles (`campaign_gm` grants) without holding the DM key.
 */
import { generateRawAesKey } from './aes';
import { base64ToBytes, bytesToBase64, utf8ToBytes } from './encoding';
import { deriveHybridKeypair, serializePrivateKeys, serializePublicKeys } from './hybridKem';
import { KeyWrapError, openKeyHybrid, sealKeyHybrid } from './keyWrap';
import type { HybridPrivateKeys, HybridPublicKeys } from './types';
import type { CampaignKeyKind } from '../../types/database.types';

export interface CampaignKeyContext {
  campaignId: string;
  keyKind: CampaignKeyKind;
  keyVersion: number;
}

function wrapAad(ctx: CampaignKeyContext, userId: string): Uint8Array {
  return utf8ToBytes(`campaign-realms/campaign-key/v1|${ctx.campaignId}|${ctx.keyKind}|${ctx.keyVersion}|${userId}`);
}

export function generateCampaignKey(): Uint8Array {
  return generateRawAesKey();
}

/** Hash that identifies a key version without revealing the key; base64 of 32 bytes */
export async function campaignKeyCheck(key: Uint8Array, ctx: CampaignKeyContext): Promise<string> {
  const prefix = utf8ToBytes(`campaign-realms/campaign-key-check/v1|${ctx.campaignId}|${ctx.keyKind}|${ctx.keyVersion}|`);
  const input = new Uint8Array(prefix.length + key.length);
  input.set(prefix);
  input.set(key, prefix.length);
  return bytesToBase64(new Uint8Array(await crypto.subtle.digest('SHA-256', input)));
}

export async function wrapCampaignKey(key: Uint8Array, ctx: CampaignKeyContext, userId: string, recipient: HybridPublicKeys): Promise<string> {
  return sealKeyHybrid(key, wrapAad(ctx, userId), recipient);
}

/**
 * Unwraps the caller's copy and checks it against the campaign's key check.
 * Throws KeyWrapError if the copy can't be opened or is not the right key.
 */
export async function unwrapCampaignKey(
  wrapped: string,
  ctx: CampaignKeyContext,
  userId: string,
  privateKeys: HybridPrivateKeys,
  expectedCheck: string,
): Promise<Uint8Array> {
  const key = await openKeyHybrid(wrapped, wrapAad(ctx, userId), privateKeys);
  const check = await campaignKeyCheck(key, ctx);
  if (!constantTimeEqual(base64ToBytes(check), base64ToBytes(expectedCheck))) {
    throw new KeyWrapError('Campaign key does not match the key check');
  }
  return key;
}

/**
 * Unwraps the caller's copy of an older version. Key checks are kept for the
 * current version only; whatever is opened with an older key authenticates
 * it (AES-GCM), and nothing new is ever sealed with it.
 */
export async function unwrapOlderCampaignKey(wrapped: string, ctx: CampaignKeyContext, userId: string, privateKeys: HybridPrivateKeys): Promise<Uint8Array> {
  return openKeyHybrid(wrapped, wrapAad(ctx, userId), privateKeys);
}

function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a[i] ^ b[i];
  return diff === 0;
}

export interface DmKeypair {
  publicKeys: HybridPublicKeys;
  privateKeys: HybridPrivateKeys;
}

/** The DM keypair of one campaign and DM key version, derived from the DM key */
export async function deriveDmKeypair(dmKey: Uint8Array, campaignId: string, keyVersion: number): Promise<DmKeypair> {
  const keypair = await deriveHybridKeypair(dmKey, `campaign-realms/campaign-dm-keypair/v1|${campaignId}|${keyVersion}`);
  const { x25519PublicKey, mlkemPublicKey } = serializePublicKeys(keypair);
  return { publicKeys: { x25519PublicKey, mlkemPublicKey }, privateKeys: serializePrivateKeys(keypair) };
}
