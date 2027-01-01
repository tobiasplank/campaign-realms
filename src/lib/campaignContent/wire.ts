/**
 * Transport format of campaign content between browser, API routes and
 * PostgREST (phase 10.1). Ciphertext only; decryption happens in the browser.
 */
import { base64ByteLength, base64ToBytea, byteaToBase64 } from '../characters/wire';
import type { Origin } from '../crypto/formerMembers';
import { originWire } from '../crypto/originWire';
import { characterPersonWire, envelopeWire, type CharacterPerson } from '../characters/wire';
import { arr, bool, int, narrowed, nullable, obj, str, type Parser } from '../api/wire';
import { parseContentEnvelope, toContentRecipientKind, type ContentEnvelope, type ContentRecipientKind } from '../crypto/campaignContent';
import { HYBRID_WRAPPED_BYTES, SYMMETRIC_WRAPPED_BYTES } from '../crypto/keyWrap';
import {
  toCampaignContentKind,
  toCampaignContentVisibility,
  type CampaignContentKind,
  type CampaignContentVisibility,
} from '../../types/database.types';
import { isObject, isUuid } from '../validate';

/** 256 KiB ciphertext in base64 plus signature and up to 200 grants of 1.2 KB */
export const MAX_CONTENT_BODY_BYTES = 700_000;
export const MAX_CONTENT_GRANTS = 200;
/** Code of the answer when a new row's id is in use already */
export const CONTENT_TAKEN = 'content_taken';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** A content key grant the caller may use */
export interface ContentGrant {
  id: string;
  recipientKind: ContentRecipientKind;
  recipientId: string;
  keyVersion: number;
  /** Campaign or DM key version for campaign grants, null for member grants */
  campaignKeyVersion: number | null;
  wrappedKey: string;
}

/** One content row as the browser receives it */
export interface ContentRecord {
  id: string;
  campaignId: string;
  kind: CampaignContentKind;
  visibility: CampaignContentVisibility;
  envelope: ContentEnvelope;
  author: CharacterPerson | null;
  /** Only once the signature is gone with its author's account */
  origin?: Origin;
  creatorId: string | null;
  rekeyRequired: boolean;
  /** Taken from the players without a new signature: `visibility` says whom its author signed it for */
  withheld?: boolean;
  createdAt: string;
  updatedAt: string;
  /** Grants of the current key version that RLS shows the caller */
  grants: ContentGrant[];
}

/** An older version (DM roles only) */
export interface ContentRevisionRecord {
  revision: number;
  visibility: CampaignContentVisibility;
  envelope: ContentEnvelope;
  author: CharacterPerson | null;
  /** Only once the signature is gone with its author's account */
  origin?: Origin;
  savedAt: string;
}

export interface ContentGrantRow {
  id: string;
  content_id: string;
  key_version: number;
  recipient_kind: string;
  recipient_id: string;
  campaign_key_version: number | null;
  wrapped_key: string;
}

export function rowToEnvelope(row: { key_version: number; revision: number; iv: string; ciphertext: string; signature: string }): ContentEnvelope | null {
  const iv = byteaToBase64(row.iv);
  const ct = byteaToBase64(row.ciphertext);
  const sig = byteaToBase64(row.signature);
  if (!iv || !ct || sig === null) return null;
  return parseContentEnvelope({ v: 1, iv, ct, sig, keyVersion: row.key_version, revision: row.revision }, true);
}

export function rowToGrant(row: ContentGrantRow): ContentGrant | null {
  const recipientKind = toContentRecipientKind(row.recipient_kind);
  const wrappedKey = byteaToBase64(row.wrapped_key);
  if (!recipientKind || !wrappedKey) return null;
  return {
    id: row.id,
    recipientKind,
    recipientId: row.recipient_id,
    keyVersion: row.key_version,
    campaignKeyVersion: row.campaign_key_version,
    wrappedKey,
  };
}

/** A grant as the browser sends it with a save */
export interface ContentGrantInput {
  recipientKind: ContentRecipientKind;
  recipientId: string;
  campaignKeyVersion?: number;
  wrappedKey: string;
}

/** Body of `PUT /api/campaigns/<id>/content/<content id>` */
export interface SaveContentBody {
  kind: CampaignContentKind;
  visibility: CampaignContentVisibility;
  envelope: ContentEnvelope;
  grants: ContentGrantInput[];
  /** Kinds of `namesHolders`, and only they: members who hold the row as the page knows it */
  holders?: string[];
  /**
   * The outside of a document, and only it: id of its inside, which the server
   * knows only encrypted otherwise. Missing where nobody can vouch that both
   * belong together (`reconcileDocumentKeys`); the server then keeps what it knows.
   */
  textId?: string;
}

/**
 * Members pass documents on without a DM role, so a save says who holds the
 * row on its page. When that has changed the server refuses, otherwise a page
 * that is out of date would hand the new key to a former holder.
 */
export const namesHolders = (kind: CampaignContentKind): boolean => kind === 'document' || kind === 'document_text';

/** The body of a save; `holders` of the row as the page knows it, for the kinds that name them */
export const toSaveBody = ({ kind, visibility, textId }: Pick<SaveContentBody, 'kind' | 'visibility' | 'textId'>, envelope: ContentEnvelope, grants: ContentGrantInput[], holders: readonly string[] = []): SaveContentBody => ({
  kind,
  visibility,
  envelope,
  grants,
  ...(namesHolders(kind) ? { holders: [...holders] } : {}),
  ...(textId ? { textId } : {}),
});

const isPositiveInt = (value: unknown): value is number => Number.isInteger(value) && (value as number) > 0;

/**
 * Strict check of a grant list: known recipient kinds, wrapped keys of the
 * exact size of their wrapping, campaign key versions only on campaign
 * grants, no recipient twice. Null when malformed.
 */
export function parseGrantInputs(value: unknown): ContentGrantInput[] | null {
  if (!Array.isArray(value) || value.length > MAX_CONTENT_GRANTS) return null;
  const grants: ContentGrantInput[] = [];
  for (const entry of value as unknown[]) {
    if (!isObject(entry)) return null;
    const item = entry;
    const recipientKind = toContentRecipientKind(item.recipientKind);
    if (!recipientKind || typeof item.recipientId !== 'string' || !UUID.test(item.recipientId)) return null;
    const expectedBytes = recipientKind === 'campaign' ? SYMMETRIC_WRAPPED_BYTES : HYBRID_WRAPPED_BYTES;
    if (base64ByteLength(item.wrappedKey, expectedBytes) !== expectedBytes) return null;
    const isCampaignGrant = recipientKind !== 'user';
    if (isCampaignGrant !== isPositiveInt(item.campaignKeyVersion)) return null;
    if (grants.some((other) => other.recipientKind === recipientKind && other.recipientId === item.recipientId)) return null;
    grants.push({
      recipientKind,
      recipientId: item.recipientId,
      ...(isCampaignGrant ? { campaignKeyVersion: item.campaignKeyVersion as number } : {}),
      wrappedKey: item.wrappedKey as string,
    });
  }
  return grants;
}

export function parseSaveContentBody(value: unknown): SaveContentBody | null {
  if (!isObject(value)) return null;
  const record = value;
  const kind = toCampaignContentKind(record.kind);
  const visibility = toCampaignContentVisibility(record.visibility);
  const envelope = parseContentEnvelope(record.envelope);
  const grants = parseGrantInputs(record.grants ?? []);
  if (!kind || !visibility || !envelope || !grants) return null;
  if ((kind === 'ruleset' || kind === 'advancements' || kind === 'currencies') && visibility !== 'party') return null;
  const { holders, textId } = record;
  if (kind !== 'document' && textId !== undefined) return null;
  if (!namesHolders(kind)) return holders === undefined ? { kind, visibility, envelope, grants } : null;
  if (!Array.isArray(holders) || holders.length > MAX_CONTENT_GRANTS || !holders.every(isUuid)) return null;
  if (textId === undefined) return { kind, visibility, envelope, grants, holders };
  return isUuid(textId) ? { kind, visibility, envelope, grants, holders, textId } : null;
}

/** Arguments of public.save_campaign_content */
export function toSaveArgs(campaignId: string, contentId: string, body: SaveContentBody) {
  return {
    p_campaign_id: campaignId,
    p_content_id: contentId,
    p_kind: body.kind,
    p_visibility: body.visibility,
    p_key_version: body.envelope.keyVersion,
    p_revision: body.envelope.revision,
    p_iv: base64ToBytea(body.envelope.iv),
    p_ciphertext: base64ToBytea(body.envelope.ct),
    p_signature: base64ToBytea(body.envelope.sig),
    p_grants: body.grants.map((grant) => ({ ...grant })),
  };
}

// Response parsers (audit fix plan WP-21, F-A5-11)
const contentGrantWire: Parser<ContentGrant> = obj({
  id: str,
  recipientKind: narrowed(toContentRecipientKind),
  recipientId: str,
  keyVersion: int,
  campaignKeyVersion: nullable(int),
  wrappedKey: str,
});

/** Rows one question before a deletion names */
export const DELETABLE_IDS = 400;

export const contentRecordWire: Parser<ContentRecord> = obj(
  {
    id: str,
    campaignId: str,
    kind: narrowed(toCampaignContentKind),
    visibility: narrowed(toCampaignContentVisibility),
    envelope: envelopeWire,
    author: nullable(characterPersonWire),
    creatorId: nullable(str),
    rekeyRequired: bool,
    createdAt: str,
    updatedAt: str,
    grants: arr(contentGrantWire),
  },
  { origin: originWire, withheld: bool },
);

/** A row of `?outline=1` */
export const contentOutlineWire: Parser<Pick<ContentRecord, 'id' | 'kind' | 'visibility' | 'rekeyRequired' | 'withheld'>> = obj(
  {
    id: str,
    kind: narrowed(toCampaignContentKind),
    visibility: narrowed(toCampaignContentVisibility),
    rekeyRequired: bool,
  },
  { withheld: bool },
);

export const contentRevisionWire: Parser<ContentRevisionRecord> = obj(
  {
    revision: int,
    visibility: narrowed(toCampaignContentVisibility),
    envelope: envelopeWire,
    author: nullable(characterPersonWire),
    savedAt: str,
  },
  { origin: originWire },
);
