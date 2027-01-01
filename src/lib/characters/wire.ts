/**
 * Transport format of character data between browser, API routes and
 * PostgREST.
 *
 * - The browser sends and receives base64 (the section envelope from
 *   src/lib/crypto/characterSections.ts, wrapped keys).
 * - PostgREST reads and writes bytea columns as `\x<hex>` strings.
 *
 * The functions here convert between both and are shared by the API routes
 * and the server-side page loaders. They never see plaintext.
 */
import type { SupplyRules } from '../campaign/supplyRules';
import type { UnitSystem } from '../ui/units';
import type { CampaignCharacterRules } from '../campaign/rules';
import type { Origin } from '../crypto/formerMembers';
import { originWire } from '../crypto/originWire';
import { CHARACTER_SECTIONS, parseSectionEnvelope, type CharacterSectionName, type SectionEnvelope } from '../crypto/characterSections';
import { signingKeysWire } from '../crypto/keysWire';
import { hasOnly, isObject } from '../validate';
import { arr, bool, int, narrowed, nullable, obj, oneOf, record, str, WireError, type Parser } from '../api/wire';

/** Request bodies of section writes (plan section 6.6): 256 KiB ciphertext in base64 plus signature and key */
export const MAX_SECTION_BODY_BYTES = 300_000;

/** Wrapped section keys: hybrid KEM output is about 1.2 KB (database limit 2048 bytes) */
export const MAX_WRAPPED_KEY_BYTES = 2048;

export const CHARACTER_STATUSES = ['draft', 'complete'] as const;
export type CharacterStatus = (typeof CHARACTER_STATUSES)[number];

export const toCharacterStatus = (value: unknown): CharacterStatus | null =>
  (CHARACTER_STATUSES as readonly unknown[]).includes(value) ? (value as CharacterStatus) : null;

export const toCharacterSection = (value: unknown): CharacterSectionName | null =>
  (CHARACTER_SECTIONS as readonly unknown[]).includes(value) ? (value as CharacterSectionName) : null;

const BASE64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;
const BYTEA_HEX = /^\\x(?:[0-9a-f]{2})*$/i;

function base64ToBinary(value: string): string {
  return typeof atob === 'function' ? atob(value) : Buffer.from(value, 'base64').toString('binary');
}

function binaryToBase64(value: string): string {
  return typeof btoa === 'function' ? btoa(value) : Buffer.from(value, 'binary').toString('base64');
}

/** Base64 to the PostgREST bytea input format */
export function base64ToBytea(value: string): string {
  const binary = base64ToBinary(value);
  let hex = '\\x';
  for (let index = 0; index < binary.length; index++) hex += binary.charCodeAt(index).toString(16).padStart(2, '0');
  return hex;
}

/** PostgREST bytea output (`\x...`) to base64; null when malformed */
export function byteaToBase64(value: unknown): string | null {
  if (typeof value !== 'string' || !BYTEA_HEX.test(value)) return null;
  let binary = '';
  for (let index = 2; index < value.length; index += 2) binary += String.fromCharCode(parseInt(value.slice(index, index + 2), 16));
  return binaryToBase64(binary);
}

/** Decoded length of canonical base64 within 1..maxBytes, or null */
export function base64ByteLength(value: unknown, maxBytes: number): number | null {
  if (typeof value !== 'string' || value.length === 0 || value.length > Math.ceil(maxBytes / 3) * 4 || !BASE64.test(value)) {
    return null;
  }
  const padding = value.endsWith('==') ? 2 : value.endsWith('=') ? 1 : 0;
  const length = (value.length / 4) * 3 - padding;
  return length >= 1 && length <= maxBytes ? length : null;
}

export const isWrappedKey = (value: unknown): value is string => base64ByteLength(value, MAX_WRAPPED_KEY_BYTES) !== null;

/** A stored section as the browser receives it, with the owner's wrapped key */
export interface StoredSection {
  envelope: SectionEnvelope;
  /** Owner grant of the section's key version (base64), null when missing */
  wrappedKey: string | null;
  /** Only once the signature is gone with the account of who sealed it */
  origin?: Origin;
}

/** Plaintext metadata plus the stored sections of one character */
export interface CharacterRecord {
  id: string;
  publicId: string;
  status: CharacterStatus;
  keyVersion: number;
  campaignId: string | null;
  rekeyRequired: boolean;
  ruleset: string;
  updatedAt: string;
  sections: Partial<Record<CharacterSectionName, StoredSection>>;
  /** Campaign grants of the current key version (what the owner shares) */
  shares: CharacterShare[];
  /** Campaign a DM role parked the character in for a later player (doesn't count toward the character limit) */
  reserveCampaignId?: string;
  /**
   * Former owner who handed the character over; set until this owner's
   * browser re-encrypted it (`finishHandover`). The sections are signed by
   * that person until then.
   */
  /** Empty id and no keys when that account is gone: then the origins of the sections say what is right */
  handoverFrom?: CharacterPerson;
  /** On the character's own pages: a DM role edited it, and this browser takes the edit over first (editStore.ts) */
  editWaits?: true;
}

/** What tells an open page whether it still shows the character as it is, without any of its content (`GET /api/characters/<id>`) */
export interface CharacterHead {
  keyVersion: number;
  campaignId: string | null;
  rekeyRequired: boolean;
  /** Revisions of the sections; 0 for one that does not exist */
  card: number;
  sheet: number;
  story: number;
  /** A DM role turned the own character into an NPC */
  npc: boolean;
}

export const CAMPAIGN_RECIPIENT_KINDS = ['campaign', 'campaign_gm'] as const;
/** 'campaign': all members (campaign key); 'campaign_gm': DM roles (DM public key) */
export type CampaignRecipientKind = (typeof CAMPAIGN_RECIPIENT_KINDS)[number];

export const toCampaignRecipientKind = (value: unknown): CampaignRecipientKind | null =>
  (CAMPAIGN_RECIPIENT_KINDS as readonly unknown[]).includes(value) ? (value as CampaignRecipientKind) : null;

export interface CharacterShare {
  section: CharacterSectionName;
  recipientKind: CampaignRecipientKind;
}

/** Shares the player switches; card -> campaign and sheet -> campaign_gm always exist in a campaign */
export const OPTIONAL_SHARES = [
  { section: 'sheet', recipientKind: 'campaign' },
  { section: 'story', recipientKind: 'campaign_gm' },
] as const satisfies readonly CharacterShare[];

/** The play state for DM roles: the owner's client grants it in a campaign, so DM roles see and manage the sheet at the table */
export const PLAY_STATE_SHARE = { section: 'state', recipientKind: 'campaign_gm' } as const satisfies CharacterShare;

export const isStateShared = ({ shares }: { shares: readonly CharacterShare[] }): boolean => shares.some((share) => share.section === PLAY_STATE_SHARE.section && share.recipientKind === PLAY_STATE_SHARE.recipientKind);

export const REQUIRED_SHARES = [
  { section: 'card', recipientKind: 'campaign' },
  { section: 'sheet', recipientKind: 'campaign_gm' },
] as const satisfies readonly CharacterShare[];

/** A section key granted to the campaign or its DM roles */
export interface CampaignGrantKey {
  recipientKind: CampaignRecipientKind;
  campaignKeyVersion: number;
  wrappedKey: string;
}

/** A stored section as campaign members receive it, with the campaign grants they may use */
export interface GrantedSection {
  envelope: SectionEnvelope;
  grants: CampaignGrantKey[];
  origin?: Origin;
}

/** Public signing keys and display name of a user (owner or approver) */
export interface CharacterPerson {
  id: string;
  name: string;
  signingKeys: { ed25519PublicKey: string; mldsaPublicKey: string } | null;
}

/** A DM approval as stored; clients verify signature and hash themselves */
export interface ApprovalRecord {
  id: string;
  approver: CharacterPerson;
  revision: number;
  keyVersion: number;
  sheetHash: string;
  signature: string;
  snapshot: { iv: string; ct: string };
  approvedAt: string;
  origin?: Origin;
}

/** A character of a campaign as members see it (only the sections they may read) */
export interface CampaignCharacterRecord {
  id: string;
  publicId: string;
  status: CharacterStatus;
  keyVersion: number;
  campaignId: string;
  ruleset: string;
  owner: CharacterPerson;
  updatedAt: string;
  sections: Partial<Record<CharacterSectionName, GrantedSection>>;
  approvals: ApprovalRecord[];
  /** The approvals could not be read: whether the sheet is approved is not known, it is not waiting */
  approvalsUnread?: true;
  /** Parked by its owner (a DM role) for a later player */
  reserve?: true;
  /** Handed over, not yet re-encrypted by the new owner (`owner.signingKeys` are the former owner's until then) */
  handoverPending?: true;
}

/** Row of character_sections (bytea columns as PostgREST returns them) */
export interface SectionRow {
  section: string;
  key_version: number;
  revision: number;
  iv: string;
  ciphertext: string;
  owner_signature: string;
}

export function sectionRowToEnvelope(row: SectionRow): SectionEnvelope | null {
  const iv = byteaToBase64(row.iv);
  const ct = byteaToBase64(row.ciphertext);
  const sig = byteaToBase64(row.owner_signature);
  if (!iv || !ct || sig === null) return null;
  return parseSectionEnvelope({ v: 1, iv, ct, sig, keyVersion: row.key_version, revision: row.revision }, true);
}

export function envelopeToSectionColumns(envelope: SectionEnvelope) {
  return {
    key_version: envelope.keyVersion,
    revision: envelope.revision,
    iv: base64ToBytea(envelope.iv),
    ciphertext: base64ToBytea(envelope.ct),
    owner_signature: base64ToBytea(envelope.sig),
  };
}

/** A sealed section as the functions take it that store it together with its key */
const sealedArgs = (characterId: string, section: CharacterSectionName, { keyVersion, iv, ct, sig }: SectionEnvelope) => ({
  p_character_id: characterId,
  p_section: section,
  p_key_version: keyVersion,
  p_iv: base64ToBytea(iv),
  p_ciphertext: base64ToBytea(ct),
  p_signature: base64ToBytea(sig),
});

/** The first revision with its wrapped key (public.create_character_section) */
export const firstSectionArgs = (characterId: string, section: CharacterSectionName, envelope: SectionEnvelope, wrappedKey: string) => ({
  ...sealedArgs(characterId, section, envelope),
  p_wrapped_key: base64ToBytea(wrappedKey),
});

/** The next revision under a new key, whose grants come beside it (public.reseal_npc_section) */
export const resealArgs = (characterId: string, section: CharacterSectionName, envelope: SectionEnvelope) => ({ ...sealedArgs(characterId, section, envelope), p_revision: envelope.revision });

/** A section sealed for a new key version, as the rekey functions take it */
export interface SealedSectionInput {
  section: CharacterSectionName;
  revision: number;
  keyVersion: number;
  iv: string;
  ciphertext: string;
  signature: string;
}

/**
 * `[{ section, envelope }]` of a re-encryption: valid envelopes, each
 * section once, one shared key version. Null when malformed.
 */
export function parseSealedSections(value: unknown): SealedSectionInput[] | null {
  if (!Array.isArray(value) || value.length === 0 || value.length > CHARACTER_SECTIONS.length) return null;
  const sealed: SealedSectionInput[] = [];
  for (const item of value) {
    if (!isObject(item) || !hasOnly(item, ['section', 'envelope'])) return null;
    const section = toCharacterSection(item.section);
    const envelope = parseSectionEnvelope(item.envelope);
    if (!section || !envelope || sealed.some((other) => other.section === section)) return null;
    sealed.push({ section, revision: envelope.revision, keyVersion: envelope.keyVersion, iv: envelope.iv, ciphertext: envelope.ct, signature: envelope.sig });
  }
  return new Set(sealed.map((item) => item.keyVersion)).size === 1 ? sealed : null;
}

/** Sections in the shape of the database functions (key version comes from the character) */
export const toSectionArgs = (sealed: SealedSectionInput[]) => sealed.map(({ keyVersion: _keyVersion, ...rest }) => rest);

/** A campaign a character is created for or brought into (plan section 6.11) */
export interface WizardCampaignLink {
  id: string;
  publicId: string;
  title: string;
}

/** Campaign context of the character wizard, with the campaign's rules */
export interface WizardCampaign extends WizardCampaignLink {
  rules: CampaignCharacterRules;
  supplies: SupplyRules;
  /** The campaign's unit system; the language's when unset */
  units?: UnitSystem;
  /** The user holds a DM role here and may park new characters in reserve for a later player */
  dm?: true;
}

// ---------------------------------------------------------------------------
// Response parsers (audit fix plan WP-21, F-A5-11)
// ---------------------------------------------------------------------------

export const envelopeWire: Parser<SectionEnvelope> = narrowed((value) => parseSectionEnvelope(value, true));
export const trueWire: Parser<true> = (value, path) => {
  if (value !== true) throw new WireError(path ?? '');
  return true;
};

/** A map from section names to `parser` values; other keys are rejected */
export function sectionMap<T>(parser: Parser<T>): Parser<Partial<Record<CharacterSectionName, T>>> {
  const all = record(parser);
  return (value, path) => {
    const parsed = all(value, path);
    const out: Partial<Record<CharacterSectionName, T>> = {};
    for (const [key, entry] of Object.entries(parsed)) {
      const section = toCharacterSection(key);
      if (!section) throw new WireError(`${path ?? ''} (unknown section)`);
      out[section] = entry;
    }
    return out;
  };
}

export const characterPersonWire: Parser<CharacterPerson> = obj({
  id: str,
  name: str,
  signingKeys: nullable(signingKeysWire),
});

/** A section with the key wrapped for its owner */
export const characterHeadWire: Parser<CharacterHead> = obj({ keyVersion: int, campaignId: nullable(str), rekeyRequired: bool, card: int, sheet: int, story: int, npc: bool });

export const storedSectionWire: Parser<StoredSection> = obj({ envelope: envelopeWire, wrappedKey: nullable(str) }, { origin: originWire });

export const characterRecordWire: Parser<CharacterRecord> = obj(
  {
    id: str,
    publicId: str,
    status: oneOf(CHARACTER_STATUSES),
    keyVersion: int,
    campaignId: nullable(str),
    rekeyRequired: bool,
    ruleset: str,
    updatedAt: str,
    sections: sectionMap(storedSectionWire),
    shares: arr(obj({ section: oneOf(CHARACTER_SECTIONS), recipientKind: oneOf(CAMPAIGN_RECIPIENT_KINDS) })),
  },
  { reserveCampaignId: str, handoverFrom: characterPersonWire, editWaits: trueWire },
);

export const approvalRecordWire: Parser<ApprovalRecord> = obj(
  {
    id: str,
    approver: characterPersonWire,
    revision: int,
    keyVersion: int,
    sheetHash: str,
    signature: str,
    snapshot: obj({ iv: str, ct: str }),
    approvedAt: str,
  },
  { origin: originWire },
);

export const campaignCharacterRecordWire: Parser<CampaignCharacterRecord> = obj(
  {
    id: str,
    publicId: str,
    status: oneOf(CHARACTER_STATUSES),
    keyVersion: int,
    campaignId: str,
    ruleset: str,
    owner: characterPersonWire,
    updatedAt: str,
    sections: sectionMap(obj({ envelope: envelopeWire, grants: arr(obj({ recipientKind: oneOf(CAMPAIGN_RECIPIENT_KINDS), campaignKeyVersion: int, wrappedKey: str })) }, { origin: originWire })),
    approvals: arr(approvalRecordWire),
  },
  { approvalsUnread: trueWire, reserve: trueWire, handoverPending: trueWire },
);
