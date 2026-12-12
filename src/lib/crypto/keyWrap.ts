/**
 * Wrapping of character section keys for `character_key_grants`
 * (plan section 6.3).
 *
 * - `owner`: hybrid KEM (X25519 + ML-KEM-768) to the owner's public keys.
 *   Layout: version 1 | ephemeral X25519 key (32) | ML-KEM ciphertext (1088)
 *   | IV (12) | wrapped key with GCM tag (48) = 1181 bytes.
 * - `campaign_gm`: hybrid KEM to the campaign's DM public key, same layout.
 * - `campaign`: AES-256-GCM with the campaign key.
 *   Layout: version 2 | IV (12) | wrapped key with GCM tag (48) = 61 bytes.
 *
 * The AAD binds every wrapped key to character, section, key version and
 * recipient, so the server can't hand a grant of one section or character
 * out as another.
 */
import { decryptAesGcm, encryptAesGcm } from './aes';
import { base64ToBytes, bytesToBase64, utf8ToBytes } from './encoding';
import { decapsulateHybrid, encapsulateHybrid } from './hybridKem';
import type { CharacterSectionName } from './characterSections';
import type { HybridPrivateKeys, HybridPublicKeys } from './types';

export const GRANT_RECIPIENT_KINDS = ['owner', 'campaign', 'campaign_gm', 'controller'] as const;
export type GrantRecipientKind = (typeof GRANT_RECIPIENT_KINDS)[number];

export interface KeyWrapContext {
  characterId: string;
  section: CharacterSectionName;
  keyVersion: number;
  recipientKind: GrantRecipientKind;
  /** User id for `owner` and `controller` (the member an NPC is assigned to), campaign id otherwise */
  recipientId: string;
}

const HYBRID_VERSION = 1;
const SYMMETRIC_VERSION = 2;
const X25519_BYTES = 32;
const MLKEM_CIPHERTEXT_BYTES = 1088;
const IV_BYTES = 12;
const WRAPPED_KEY_BYTES = 32 + 16;
export const HYBRID_WRAPPED_BYTES = 1 + X25519_BYTES + MLKEM_CIPHERTEXT_BYTES + IV_BYTES + WRAPPED_KEY_BYTES;
export const SYMMETRIC_WRAPPED_BYTES = 1 + IV_BYTES + WRAPPED_KEY_BYTES;

export class KeyWrapError extends Error {}

function wrapAad(ctx: KeyWrapContext): Uint8Array {
  return utf8ToBytes(
    `campaign-realms/character-key/v1|${ctx.characterId}|${ctx.section}|${ctx.keyVersion}|${ctx.recipientKind}|${ctx.recipientId}`,
  );
}

function concat(parts: readonly Uint8Array[]): Uint8Array {
  const result = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    result.set(part, offset);
    offset += part.length;
  }
  return result;
}

function assertKey(key: Uint8Array): void {
  if (key.length !== 32) throw new KeyWrapError('Section keys are 32 bytes');
}

/**
 * Hybrid wrapping of a 32-byte key to someone's public keys, bound to `aad`.
 * Shared by owner grants and campaign keys (campaignKeys.ts); returns base64.
 */
export async function sealKeyHybrid(key: Uint8Array, aad: Uint8Array, recipient: HybridPublicKeys): Promise<string> {
  assertKey(key);
  const { sharedSecret, encapsulation } = await encapsulateHybrid(recipient);
  const { iv, ciphertext } = await encryptAesGcm(sharedSecret, key, aad);
  return bytesToBase64(
    concat([
      Uint8Array.of(HYBRID_VERSION),
      base64ToBytes(encapsulation.ephemeralX25519PublicKey),
      base64ToBytes(encapsulation.mlkemCiphertext),
      base64ToBytes(iv),
      base64ToBytes(ciphertext),
    ]),
  );
}

/** Opens a key from `sealKeyHybrid`; throws KeyWrapError on any mismatch */
export async function openKeyHybrid(wrapped: string, aad: Uint8Array, recipient: HybridPrivateKeys): Promise<Uint8Array> {
  const bytes = base64ToBytes(wrapped);
  if (bytes.length !== HYBRID_WRAPPED_BYTES || bytes[0] !== HYBRID_VERSION) throw new KeyWrapError('Malformed hybrid key');
  let offset = 1;
  const take = (length: number) => bytes.slice(offset, (offset += length));
  const ephemeral = take(X25519_BYTES);
  const mlkemCiphertext = take(MLKEM_CIPHERTEXT_BYTES);
  const iv = take(IV_BYTES);
  const ciphertext = take(WRAPPED_KEY_BYTES);
  try {
    const sharedSecret = await decapsulateHybrid(recipient, {
      ephemeralX25519PublicKey: bytesToBase64(ephemeral),
      mlkemCiphertext: bytesToBase64(mlkemCiphertext),
    });
    return await decryptAesGcm(sharedSecret, { iv: bytesToBase64(iv), ciphertext: bytesToBase64(ciphertext) }, aad);
  } catch {
    throw new KeyWrapError('Hybrid key can not be opened');
  }
}

/** Wraps a section key for the owner; returns base64 */
export async function wrapKeyForOwner(key: Uint8Array, ctx: KeyWrapContext, owner: HybridPublicKeys): Promise<string> {
  if (ctx.recipientKind !== 'owner') throw new KeyWrapError('Hybrid wrapping is for owner grants');
  return sealKeyHybrid(key, wrapAad(ctx), owner);
}

export async function unwrapKeyForOwner(wrapped: string, ctx: KeyWrapContext, owner: HybridPrivateKeys): Promise<Uint8Array> {
  return openKeyHybrid(wrapped, wrapAad(ctx), owner);
}

/** Wraps an NPC section key for the member the NPC is assigned to; returns base64 */
export async function wrapKeyForController(key: Uint8Array, ctx: KeyWrapContext, controller: HybridPublicKeys): Promise<string> {
  if (ctx.recipientKind !== 'controller') throw new KeyWrapError('Controller wrapping is for controller grants');
  return sealKeyHybrid(key, wrapAad(ctx), controller);
}

export async function unwrapKeyForController(wrapped: string, ctx: KeyWrapContext, controller: HybridPrivateKeys): Promise<Uint8Array> {
  if (ctx.recipientKind !== 'controller') throw new KeyWrapError('Controller wrapping is for controller grants');
  return openKeyHybrid(wrapped, wrapAad(ctx), controller);
}

/** Wraps a section key for the DM roles of a campaign (DM public key); returns base64 */
export async function wrapKeyForDm(key: Uint8Array, ctx: KeyWrapContext, dmPublicKeys: HybridPublicKeys): Promise<string> {
  if (ctx.recipientKind !== 'campaign_gm') throw new KeyWrapError('DM wrapping is for campaign_gm grants');
  return sealKeyHybrid(key, wrapAad(ctx), dmPublicKeys);
}

export async function unwrapKeyForDm(wrapped: string, ctx: KeyWrapContext, dmPrivateKeys: HybridPrivateKeys): Promise<Uint8Array> {
  return openKeyHybrid(wrapped, wrapAad(ctx), dmPrivateKeys);
}

/**
 * AES-256-GCM wrapping of a 32-byte key with another symmetric key, bound to
 * `aad`. Shared by character and campaign content grants; returns base64.
 */
export async function sealKeySymmetric(key: Uint8Array, aad: Uint8Array, wrappingKey: Uint8Array): Promise<string> {
  assertKey(key);
  const { iv, ciphertext } = await encryptAesGcm(wrappingKey, key, aad);
  return bytesToBase64(concat([Uint8Array.of(SYMMETRIC_VERSION), base64ToBytes(iv), base64ToBytes(ciphertext)]));
}

/** Opens a key from `sealKeySymmetric`; throws KeyWrapError on any mismatch */
export async function openKeySymmetric(wrapped: string, aad: Uint8Array, wrappingKey: Uint8Array): Promise<Uint8Array> {
  const bytes = base64ToBytes(wrapped);
  if (bytes.length !== SYMMETRIC_WRAPPED_BYTES || bytes[0] !== SYMMETRIC_VERSION) throw new KeyWrapError('Malformed symmetric grant');
  try {
    return await decryptAesGcm(
      wrappingKey,
      { iv: bytesToBase64(bytes.slice(1, 1 + IV_BYTES)), ciphertext: bytesToBase64(bytes.slice(1 + IV_BYTES)) },
      aad,
    );
  } catch {
    throw new KeyWrapError('Symmetric grant can not be opened');
  }
}

/** Wraps a section key with the campaign key; returns base64 */
export async function wrapKeyWithCampaignKey(key: Uint8Array, ctx: KeyWrapContext, campaignKey: Uint8Array): Promise<string> {
  if (ctx.recipientKind !== 'campaign') throw new KeyWrapError('Symmetric wrapping is for campaign grants');
  return sealKeySymmetric(key, wrapAad(ctx), campaignKey);
}

export async function unwrapKeyWithCampaignKey(wrapped: string, ctx: KeyWrapContext, campaignKey: Uint8Array): Promise<Uint8Array> {
  return openKeySymmetric(wrapped, wrapAad(ctx), campaignKey);
}

// ---------------------------------------------------------------------------
// Portraits (plan section 6.6): WebP bytes encrypted with their own key,
// which is stored in the `card` section. Layout: IV (12) | ciphertext.
// ---------------------------------------------------------------------------

const PORTRAIT_AAD = utf8ToBytes('campaign-realms/character-portrait/v1');

export async function encryptPortrait(webp: Uint8Array, key: Uint8Array): Promise<Uint8Array> {
  assertKey(key);
  const { iv, ciphertext } = await encryptAesGcm(key, webp, PORTRAIT_AAD);
  return concat([base64ToBytes(iv), base64ToBytes(ciphertext)]);
}

export async function decryptPortrait(bytes: Uint8Array, key: Uint8Array): Promise<Uint8Array> {
  if (bytes.length <= IV_BYTES + 16) throw new KeyWrapError('Malformed portrait');
  try {
    return await decryptAesGcm(
      key,
      { iv: bytesToBase64(bytes.slice(0, IV_BYTES)), ciphertext: bytesToBase64(bytes.slice(IV_BYTES)) },
      PORTRAIT_AAD,
    );
  } catch {
    throw new KeyWrapError('Portrait can not be decrypted');
  }
}
