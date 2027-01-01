/**
 * Encryption of campaign content (plan sections 7.1 and 7.5, phase 10.1).
 *
 * - Every content row has its own 32-byte content key. The key is wrapped
 *   for the campaign key (`campaign`), the DM key (`campaign_gm`) or single
 *   members (`user`) in `campaign_content_key_grants`. Rotating a campaign
 *   key only re-wraps grants.
 * - AAD binds each ciphertext to `campaign | content id | kind | visibility |
 *   key version | revision`; the server can't relabel kind or visibility,
 *   move content to another campaign or replay it as another revision.
 * - The author (last editor) signs AAD, IV and ciphertext with the hybrid
 *   signing key.
 * - The envelope is the same as for character sections:
 *   `{ v: 1, iv, ct, sig, keyVersion, revision }`.
 */
import { isSignedBy, type Signer } from './formerMembers';
import { decryptAesGcm, encryptAesGcm, generateRawAesKey } from './aes';
import { base64ToBytes, bytesToBase64, bytesToUtf8, joinFields, utf8ToBytes } from './encoding';
import { padPlaintext, unpadPlaintext } from './padding';
import { signHybrid } from './signing';
import { freeTurn } from './turns';
import { parseSectionEnvelope, type SectionEnvelope } from './characterSections';
import { KeyWrapError, openKeyHybrid, openKeySymmetric, sealKeyHybrid, sealKeySymmetric } from './keyWrap';
import type { HybridPrivateKeys, HybridPublicKeys, SigningPrivateKeys } from './types';
import {
  CAMPAIGN_CONTENT_KINDS,
  CAMPAIGN_CONTENT_VISIBILITIES,
  type CampaignContentKind,
  type CampaignContentVisibility,
} from '../../types/database.types';

export type ContentEnvelope = SectionEnvelope;

/** Strict envelope check without any key (API routes check bodies with it) */
export const parseContentEnvelope: typeof parseSectionEnvelope = parseSectionEnvelope;

export interface ContentContext {
  campaignId: string;
  contentId: string;
  kind: CampaignContentKind;
  visibility: CampaignContentVisibility;
  keyVersion: number;
  revision: number;
}

export const CONTENT_ERROR_CODES = ['context-invalid', 'context-mismatch', 'signature-invalid', 'decrypt-failed', 'malformed'] as const;
export type ContentErrorCode = (typeof CONTENT_ERROR_CODES)[number];

export class ContentError extends Error {
  readonly code: ContentErrorCode;

  constructor(code: ContentErrorCode) {
    super(`Campaign content: ${code}`);
    this.code = code;
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const MAX_COUNTER = 2 ** 31 - 1;
const isCounter = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 1 && (value as number) <= MAX_COUNTER;

function assertContext(ctx: ContentContext): void {
  const valid =
    UUID.test(ctx.campaignId) &&
    UUID.test(ctx.contentId) &&
    (CAMPAIGN_CONTENT_KINDS as readonly string[]).includes(ctx.kind) &&
    (CAMPAIGN_CONTENT_VISIBILITIES as readonly string[]).includes(ctx.visibility) &&
    isCounter(ctx.keyVersion) &&
    isCounter(ctx.revision);
  if (!valid) throw new ContentError('context-invalid');
}

/**
 * The kind label inside the AAD. Commoners were called 'npc' when their rows
 * were sealed; the label stays so existing rows keep opening.
 */
export const contentAadKind = (kind: ContentContext['kind']): string => (kind === 'commoner' ? 'npc' : kind);

/** AAD: `campaign-realms/campaign-content/v1|<campaign>|<id>|<kind label>|<visibility>|<key version>|<revision>` */
export function contentAad(ctx: ContentContext): Uint8Array {
  assertContext(ctx);
  return utf8ToBytes(
    `campaign-realms/campaign-content/v1|${ctx.campaignId}|${ctx.contentId}|${contentAadKind(ctx.kind)}|${ctx.visibility}|${ctx.keyVersion}|${ctx.revision}`,
  );
}

/** What the author signs: the context and the sealed bytes */
export const contentMessage = (ctx: ContentContext, sealed: Pick<ContentEnvelope, 'iv' | 'ct'>): Uint8Array => joinFields([contentAad(ctx), base64ToBytes(sealed.iv), base64ToBytes(sealed.ct)]);

export async function sealContent(
  key: Uint8Array | CryptoKey,
  ctx: ContentContext,
  value: unknown,
  authorKeys: SigningPrivateKeys,
): Promise<ContentEnvelope> {
  const aad = contentAad(ctx);
  const padded = padPlaintext(utf8ToBytes(JSON.stringify(value)));
  const { iv, ciphertext } = await encryptAesGcm(key, padded, aad);
  const signature = signHybrid('campaign-content', contentMessage(ctx, { iv, ct: ciphertext }), authorKeys);
  return { v: 1, iv, ct: ciphertext, sig: bytesToBase64(signature), keyVersion: ctx.keyVersion, revision: ctx.revision };
}

/**
 * Verifies the author's signature, then decrypts. `ctx` comes from the row
 * (campaign, id, kind, visibility) and must match the envelope's counters.
 * Returns parsed JSON that is still untrusted: pass it through
 * `parseContentPayload`.
 */
export async function openContent(
  key: Uint8Array | CryptoKey,
  ctx: ContentContext,
  envelope: ContentEnvelope,
  authorKeys: Signer,
): Promise<unknown> {
  if (envelope.keyVersion !== ctx.keyVersion || envelope.revision !== ctx.revision) throw new ContentError('context-mismatch');
  const aad = contentAad(ctx);
  await freeTurn();
  if (!(await isSignedBy({ domain: 'campaign-content', message: contentMessage(ctx, envelope), signature: envelope.sig }, authorKeys))) throw new ContentError('signature-invalid');
  let padded: Uint8Array;
  try {
    padded = await decryptAesGcm(key, { iv: envelope.iv, ciphertext: envelope.ct }, aad);
  } catch {
    throw new ContentError('decrypt-failed');
  }
  try {
    return JSON.parse(bytesToUtf8(unpadPlaintext(padded)));
  } catch {
    throw new ContentError('malformed');
  }
}

// ---------------------------------------------------------------------------
// Content keys and their grants
// ---------------------------------------------------------------------------

export const CONTENT_RECIPIENT_KINDS = ['campaign', 'campaign_gm', 'user'] as const;
export type ContentRecipientKind = (typeof CONTENT_RECIPIENT_KINDS)[number];

export const toContentRecipientKind = (value: unknown): ContentRecipientKind | null =>
  (CONTENT_RECIPIENT_KINDS as readonly unknown[]).includes(value) ? (value as ContentRecipientKind) : null;

export interface ContentKeyContext {
  contentId: string;
  keyVersion: number;
  recipientKind: ContentRecipientKind;
  /** Campaign id for `campaign` and `campaign_gm`, user id for `user` */
  recipientId: string;
}

function contentKeyAad(ctx: ContentKeyContext): Uint8Array {
  if (!UUID.test(ctx.contentId) || !UUID.test(ctx.recipientId) || !isCounter(ctx.keyVersion)) throw new KeyWrapError('Invalid grant context');
  return utf8ToBytes(`campaign-realms/content-key/v1|${ctx.contentId}|${ctx.keyVersion}|${ctx.recipientKind}|${ctx.recipientId}`);
}

/** A fresh random content key */
export const generateContentKey = (): Uint8Array => generateRawAesKey();

/** What a grant is wrapped with: the campaign key, or public keys (DM key, member) */
export type ContentKeyWrapper = { campaignKey: Uint8Array } | { publicKeys: HybridPublicKeys };

/** What a grant is opened with */
export type ContentKeyUnwrapper = { campaignKey: Uint8Array } | { privateKeys: HybridPrivateKeys };

export async function wrapContentKey(key: Uint8Array, ctx: ContentKeyContext, wrapper: ContentKeyWrapper): Promise<string> {
  const aad = contentKeyAad(ctx);
  if (ctx.recipientKind === 'campaign') {
    if (!('campaignKey' in wrapper)) throw new KeyWrapError('Campaign grants are wrapped with the campaign key');
    return sealKeySymmetric(key, aad, wrapper.campaignKey);
  }
  if (!('publicKeys' in wrapper)) throw new KeyWrapError('DM and member grants are wrapped with public keys');
  return sealKeyHybrid(key, aad, wrapper.publicKeys);
}

export async function unwrapContentKey(wrapped: string, ctx: ContentKeyContext, unwrapper: ContentKeyUnwrapper): Promise<Uint8Array> {
  const aad = contentKeyAad(ctx);
  if (ctx.recipientKind === 'campaign') {
    if (!('campaignKey' in unwrapper)) throw new KeyWrapError('Campaign grants are opened with the campaign key');
    return openKeySymmetric(wrapped, aad, unwrapper.campaignKey);
  }
  if (!('privateKeys' in unwrapper)) throw new KeyWrapError('DM and member grants are opened with private keys');
  return openKeyHybrid(wrapped, aad, unwrapper.privateKeys);
}

// ---------------------------------------------------------------------------
// Ids: the client chooses the id of new content, because it is part of the
// AAD. UUIDv7 keeps rows time-ordered like private.uuid_v7().
// ---------------------------------------------------------------------------

export function uuidV7(now: number = Date.now()): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let ms = Math.floor(now);
  for (let index = 5; index >= 0; index--) {
    bytes[index] = ms % 256;
    ms = Math.floor(ms / 256);
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x70;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
