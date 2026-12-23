/**
 * Encryption of character sections (`card`, `sheet`, `story`, `state`) and DM
 * approvals (plan sections 6.3 to 6.5).
 *
 * - AAD binds each ciphertext to `character id | section | key version |
 *   revision`; a ciphertext moved to another row or revision can't be
 *   decrypted.
 * - The owner signs AAD, IV and ciphertext with the hybrid signing key; the
 *   server can neither invent nor change a section.
 * - Plaintexts are padded to fixed size tiers (padding.ts).
 * - The DM signs `sha256(sheet plaintext)` with revision and ruleset.
 *
 * Envelope (the API format, plan section 6.6):
 * `{ v: 1, iv, ct, sig, keyVersion, revision }` with base64 fields.
 */
import { decryptAesGcm, encryptAesGcm } from './aes';
import { base64ToBytes, bytesToBase64, bytesToUtf8, toBufferSource, utf8ToBytes } from './encoding';
import { isCiphertextTierSize, padPlaintext, unpadPlaintext } from './padding';
import { HYBRID_SIGNATURE_BYTES, signHybrid, verifyHybrid } from './signing';
import { freeTurn } from './turns';
import type { SigningPrivateKeys, SigningPublicKeys } from './types';
import { isObject } from '../validate';

/** `state` is the owner's play state (hit points, slots, uses); it is never approved or shared */
export const CHARACTER_SECTIONS = ['card', 'sheet', 'story', 'state'] as const;
export type CharacterSectionName = (typeof CHARACTER_SECTIONS)[number];

export const ENVELOPE_VERSION = 1;
const IV_BYTES = 12;
const MAX_COUNTER = 2 ** 31 - 1;

export interface SectionContext {
  characterId: string;
  section: CharacterSectionName;
  keyVersion: number;
  revision: number;
}

export interface SectionEnvelope {
  v: typeof ENVELOPE_VERSION;
  iv: string;
  ct: string;
  sig: string;
  keyVersion: number;
  revision: number;
}

export const SECTION_ERROR_CODES = ['context-invalid', 'context-mismatch', 'signature-invalid', 'decrypt-failed', 'malformed'] as const;
export type SectionErrorCode = (typeof SECTION_ERROR_CODES)[number];

export class SectionError extends Error {
  readonly code: SectionErrorCode;

  constructor(code: SectionErrorCode) {
    super(`Character section: ${code}`);
    this.code = code;
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const isCounter = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 1 && (value as number) <= MAX_COUNTER;

function assertContext(ctx: SectionContext): void {
  const valid =
    UUID.test(ctx.characterId) &&
    (CHARACTER_SECTIONS as readonly string[]).includes(ctx.section) &&
    isCounter(ctx.keyVersion) &&
    isCounter(ctx.revision);
  if (!valid) throw new SectionError('context-invalid');
}

/** AAD of a section: `campaign-realms/character-section/v1|<id>|<section>|<key version>|<revision>` */
export function sectionAad(ctx: SectionContext): Uint8Array {
  assertContext(ctx);
  return utf8ToBytes(`campaign-realms/character-section/v1|${ctx.characterId}|${ctx.section}|${ctx.keyVersion}|${ctx.revision}`);
}

/** Fields joined with a 4-byte length before each, so no two field lists give the same bytes */
export function joinFields(fields: readonly Uint8Array[]): Uint8Array {
  const total = fields.reduce((sum, field) => sum + 4 + field.length, 0);
  const result = new Uint8Array(total);
  const view = new DataView(result.buffer);
  let offset = 0;
  for (const field of fields) {
    view.setUint32(offset, field.length);
    result.set(field, offset + 4);
    offset += 4 + field.length;
  }
  return result;
}

export async function sealSection(
  key: Uint8Array | CryptoKey,
  ctx: SectionContext,
  value: unknown,
  ownerKeys: SigningPrivateKeys
): Promise<SectionEnvelope> {
  const aad = sectionAad(ctx);
  const padded = padPlaintext(utf8ToBytes(JSON.stringify(value)));
  const { iv, ciphertext } = await encryptAesGcm(key, padded, aad);
  const signature = signHybrid('character-section', joinFields([aad, base64ToBytes(iv), base64ToBytes(ciphertext)]), ownerKeys);
  return { v: ENVELOPE_VERSION, iv, ct: ciphertext, sig: bytesToBase64(signature), keyVersion: ctx.keyVersion, revision: ctx.revision };
}

export interface OpenedSection {
  /** Parsed JSON; still untrusted, pass it through `parseCharacterSheet` etc. */
  value: unknown;
  /** Unpadded plaintext, for the approval hash */
  plaintext: Uint8Array;
}

/**
 * Verifies the owner's signature, then decrypts. `ctx` comes from the row
 * the envelope was loaded from (character id, section) and must match the
 * envelope's key version and revision.
 */
export async function openSection(
  key: Uint8Array | CryptoKey,
  ctx: SectionContext,
  envelope: SectionEnvelope,
  ownerKeys: SigningPublicKeys
): Promise<OpenedSection> {
  if (envelope.keyVersion !== ctx.keyVersion || envelope.revision !== ctx.revision) throw new SectionError('context-mismatch');
  const aad = sectionAad(ctx);
  const message = joinFields([aad, base64ToBytes(envelope.iv), base64ToBytes(envelope.ct)]);
  await freeTurn();
  if (!verifyHybrid('character-section', message, base64ToBytes(envelope.sig), ownerKeys)) throw new SectionError('signature-invalid');
  let padded: Uint8Array;
  try {
    padded = await decryptAesGcm(key, { iv: envelope.iv, ciphertext: envelope.ct }, aad);
  } catch {
    throw new SectionError('decrypt-failed');
  }
  try {
    const plaintext = unpadPlaintext(padded);
    return { value: JSON.parse(bytesToUtf8(plaintext)), plaintext };
  } catch {
    throw new SectionError('malformed');
  }
}

const BASE64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

/** Decoded length of a canonical base64 string, or null */
function base64Length(value: unknown, maxBytes: number): number | null {
  if (typeof value !== 'string' || value.length > Math.ceil(maxBytes / 3) * 4 || !BASE64.test(value)) return null;
  const padding = value.endsWith('==') ? 2 : value.endsWith('=') ? 1 : 0;
  return (value.length / 4) * 3 - padding;
}

/**
 * Strict envelope check without any key (also used by the API routes before
 * storing): exact fields, version, IV length, ciphertext size tier,
 * signature length and counters.
 */
export function parseSectionEnvelope(value: unknown): SectionEnvelope | null {
  if (!isObject(value)) return null;
  const record = value;
  const keys = Object.keys(record);
  const expected = ['v', 'iv', 'ct', 'sig', 'keyVersion', 'revision'];
  if (keys.length !== expected.length || !expected.every((key) => Object.hasOwn(record, key))) return null;
  if (record.v !== ENVELOPE_VERSION || !isCounter(record.keyVersion) || !isCounter(record.revision)) return null;
  if (base64Length(record.iv, IV_BYTES) !== IV_BYTES) return null;
  const ctLength = base64Length(record.ct, 256 * 1024);
  if (ctLength === null || !isCiphertextTierSize(ctLength)) return null;
  if (base64Length(record.sig, HYBRID_SIGNATURE_BYTES) !== HYBRID_SIGNATURE_BYTES) return null;
  return {
    v: ENVELOPE_VERSION,
    iv: record.iv as string,
    ct: record.ct as string,
    sig: record.sig as string,
    keyVersion: record.keyVersion,
    revision: record.revision,
  };
}

// ---------------------------------------------------------------------------
// DM approval (plan section 6.5)
// ---------------------------------------------------------------------------

export interface ApprovalStatement {
  characterId: string;
  campaignId: string;
  revision: number;
  ruleset: string;
  /** sha256 of the unpadded sheet plaintext */
  sheetHash: Uint8Array;
}

export async function hashSheetPlaintext(plaintext: Uint8Array): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', toBufferSource(plaintext)));
}

function approvalMessage(statement: ApprovalStatement): Uint8Array {
  const valid =
    UUID.test(statement.characterId) &&
    UUID.test(statement.campaignId) &&
    isCounter(statement.revision) &&
    /^[a-z0-9.-]{1,32}$/.test(statement.ruleset) &&
    statement.sheetHash.length === 32;
  if (!valid) throw new SectionError('context-invalid');
  return joinFields([
    utf8ToBytes(statement.characterId),
    utf8ToBytes(statement.campaignId),
    utf8ToBytes(String(statement.revision)),
    utf8ToBytes(statement.ruleset),
    statement.sheetHash,
  ]);
}

export function signApproval(statement: ApprovalStatement, dmKeys: SigningPrivateKeys): Uint8Array {
  return signHybrid('character-approval', approvalMessage(statement), dmKeys);
}

export function verifyApproval(statement: ApprovalStatement, signature: Uint8Array, dmKeys: SigningPublicKeys): boolean {
  try {
    return verifyHybrid('character-approval', approvalMessage(statement), signature, dmKeys);
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// Approval snapshot: the approved sheet plaintext, encrypted with the sheet
// key of the approved key version. DM roles decrypt it later to show what
// changed since the approval; the server only stores ciphertext.
// ---------------------------------------------------------------------------

export interface SnapshotContext {
  characterId: string;
  campaignId: string;
  keyVersion: number;
  revision: number;
}

export interface SealedSnapshot {
  iv: string;
  ct: string;
}

function snapshotAad(ctx: SnapshotContext): Uint8Array {
  const valid = UUID.test(ctx.characterId) && UUID.test(ctx.campaignId) && isCounter(ctx.keyVersion) && isCounter(ctx.revision);
  if (!valid) throw new SectionError('context-invalid');
  return utf8ToBytes(`campaign-realms/character-approval-snapshot/v1|${ctx.characterId}|${ctx.campaignId}|${ctx.keyVersion}|${ctx.revision}`);
}

export async function sealApprovalSnapshot(key: Uint8Array | CryptoKey, ctx: SnapshotContext, plaintext: Uint8Array): Promise<SealedSnapshot> {
  const { iv, ciphertext } = await encryptAesGcm(key, padPlaintext(plaintext), snapshotAad(ctx));
  return { iv, ct: ciphertext };
}

/** Unpadded sheet plaintext of the snapshot; compare its hash with the approval before using it */
export async function openApprovalSnapshot(key: Uint8Array | CryptoKey, ctx: SnapshotContext, snapshot: SealedSnapshot): Promise<Uint8Array> {
  let padded: Uint8Array;
  try {
    padded = await decryptAesGcm(key, { iv: snapshot.iv, ciphertext: snapshot.ct }, snapshotAad(ctx));
  } catch {
    throw new SectionError('decrypt-failed');
  }
  try {
    return unpadPlaintext(padded);
  } catch {
    throw new SectionError('malformed');
  }
}
