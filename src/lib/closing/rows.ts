/**
 * Signed rows of members who deleted their account, as the database lists
 * them (`private.former_rows`) and as a DM's browser gets them to confirm
 * (plan documentation/20261225_plan_account_deletion.md, section 9). The
 * server's check and the browser build the signed message here, so both ask
 * for the same bytes. Ciphertext only.
 */
import { base64ByteLength, byteaToBase64, toCharacterSection } from '../characters/wire';
import { arr, int, looseObject, narrowed, nullable, obj, oneOf, str, type Parser } from '../api/wire';
import { contentMessage } from '../crypto/campaignContent';
import { approvalMessage, sectionMessage } from '../crypto/characterSections';
import { base64ToBytes } from '../crypto/encoding';
import { FORMER_TARGETS, ORIGIN_STATES, type FormerRowRef, type FormerTarget, type OriginState, type OriginStatement, type SignedRow } from '../crypto/formerMembers';
import { inventoryMessage } from '../crypto/inventory';
import type { SigningPublicKeys } from '../crypto/types';
import { toCampaignContentKind, toCampaignContentVisibility } from '../../types/database.types';
import { HYBRID_SIGNATURE_BYTES } from '../crypto/signing';
import { isInt, isUuid, objectWith } from '../validate';

/** Rows one request asks for, both sides of a transfer counted as one; an article has up to 256 KiB */
export const CONFIRM_GROUPS = 20;
/** Signatures one request may carry (a distribution can have many receivers) */
export const CONFIRM_ROWS = 500;

export interface FormerRow {
  target: FormerTarget;
  id: string;
  section: string | null;
  revision: number | null;
  campaignId: string | null;
  authorId: string | null;
  authorRole: string | null;
  distributionId: string | null;
  holder: string | null;
  kind: string | null;
  visibility: string | null;
  keyVersion: number | null;
  /** Base64, as all bytes here */
  iv: string | null;
  ciphertext: string | null;
  signature: string;
  sheetHash: string | null;
  ruleset: string | null;
  state: OriginState | null;
  messageHash: string | null;
  confirmedBy: string | null;
  confirmedSignature: string | null;
}

const text = nullable(str);
const bytes: Parser<string | null> = nullable(narrowed(byteaToBase64));
const dbRow = looseObject({
  target: oneOf(FORMER_TARGETS),
  id: str,
  section: text,
  revision: nullable(int),
  campaign_id: text,
  author_id: text,
  author_role: text,
  distribution_id: text,
  holder: text,
  kind: text,
  visibility: text,
  key_version: nullable(int),
  iv: bytes,
  ciphertext: bytes,
  signature: narrowed(byteaToBase64),
  sheet_hash: bytes,
  ruleset: text,
  state: nullable(oneOf(ORIGIN_STATES)),
  message_hash: bytes,
  confirmed_by: text,
  confirmed_signature: bytes,
});

/** Rows of the database functions; throws a WireError on anything unexpected */
export const formerRowsOf = (value: unknown): FormerRow[] =>
  arr(dbRow)(value).map((row) => ({
    target: row.target,
    id: row.id,
    section: row.section,
    revision: row.revision,
    campaignId: row.campaign_id,
    authorId: row.author_id,
    authorRole: row.author_role,
    distributionId: row.distribution_id,
    holder: row.holder,
    kind: row.kind,
    visibility: row.visibility,
    keyVersion: row.key_version,
    iv: row.iv,
    ciphertext: row.ciphertext,
    signature: row.signature,
    sheetHash: row.sheet_hash,
    ruleset: row.ruleset,
    state: row.state,
    messageHash: row.message_hash,
    confirmedBy: row.confirmed_by,
    confirmedSignature: row.confirmed_signature,
  }));

export const signingKeysWire: Parser<SigningPublicKeys> = obj({ ed25519PublicKey: str, mldsaPublicKey: str });

/** The same row on its way to the browser */
export const formerRowWire: Parser<FormerRow> = obj({
  target: oneOf(FORMER_TARGETS),
  id: str,
  section: text,
  revision: nullable(int),
  campaignId: text,
  authorId: text,
  authorRole: text,
  distributionId: text,
  holder: text,
  kind: text,
  visibility: text,
  keyVersion: nullable(int),
  iv: text,
  ciphertext: text,
  signature: str,
  sheetHash: text,
  ruleset: text,
  state: nullable(oneOf(ORIGIN_STATES)),
  messageHash: text,
  confirmedBy: text,
  confirmedSignature: text,
});

/** What the author signed; null when the row lacks something it needs */
export function signedRowOf(row: FormerRow): SignedRow | null {
  const { campaignId, keyVersion, revision, iv, ciphertext, signature } = row;
  try {
    if (row.target === 'approval') {
      if (!campaignId || !row.holder || !row.ruleset || !row.sheetHash || revision === null) return null;
      const message = approvalMessage({ characterId: row.holder, campaignId, revision, ruleset: row.ruleset, sheetHash: base64ToBytes(row.sheetHash) });
      return { domain: 'character-approval', message, signature };
    }
    if (iv === null || ciphertext === null) return null;
    if (row.target === 'entry') {
      if (!campaignId || !row.holder) return null;
      return { domain: 'inventory-change', message: inventoryMessage({ campaignId, holder: row.holder }, { iv, ciphertext }), signature };
    }
    if (keyVersion === null || revision === null) return null;
    if (row.target === 'section') {
      const section = toCharacterSection(row.section);
      return section && { domain: 'character-section', message: sectionMessage({ characterId: row.id, section, keyVersion, revision }, { iv, ct: ciphertext }), signature };
    }
    const kind = toCampaignContentKind(row.kind);
    const visibility = toCampaignContentVisibility(row.visibility);
    if (!campaignId || !kind || !visibility) return null;
    return { domain: 'campaign-content', message: contentMessage({ campaignId, contentId: row.id, kind, visibility, keyVersion, revision }, { iv, ct: ciphertext }), signature };
  } catch {
    // An id or counter outside its form was never signed
    return null;
  }
}

/** What a confirmation names; null outside a campaign, where no DM can speak for it */
export const refOf = (row: FormerRow): FormerRowRef | null =>
  row.campaignId === null
    ? null
    : {
        target: row.target,
        campaignId: row.campaignId,
        id: row.id,
        section: row.section,
        // The confirmation of an approval stands for the row, whose signed message has the revision
        revision: row.target === 'approval' ? null : row.revision,
        authorRole: row.authorRole,
        distributionId: row.distributionId,
      };

export const rowKey = (row: { target: FormerTarget; id: string; section: string | null; revision: number | null }): string =>
  [row.target, row.id, row.section ?? '', row.target === 'approval' ? '' : (row.revision ?? '')].join('|');

/** What a DM's browser sends for one row */
export interface OriginInput {
  target: FormerTarget;
  id: string;
  section: string | null;
  revision: number | null;
  statement: OriginStatement;
  signature: string;
}

const INPUT_KEYS = ['target', 'id', 'section', 'revision', 'statement', 'signature'] as const;

/** Strict check of the body's rows; null on anything unexpected */
export function parseOriginInputs(value: unknown): OriginInput[] | null {
  if (!Array.isArray(value) || value.length === 0 || value.length > CONFIRM_ROWS) return null;
  const rows: OriginInput[] = [];
  for (const item of value) {
    const row = objectWith(item, INPUT_KEYS);
    if (!row) return null;
    const { target, id, section, revision, statement, signature } = row;
    const known = FORMER_TARGETS.find((entry) => entry === target);
    if (!known || !isUuid(id) || (statement !== 'confirmed' && statement !== 'vouched')) return null;
    if (section !== null && toCharacterSection(section) === null) return null;
    if (revision !== null && !isInt(revision, 1, 2 ** 31 - 1)) return null;
    if (typeof signature !== 'string' || base64ByteLength(signature, HYBRID_SIGNATURE_BYTES) !== HYBRID_SIGNATURE_BYTES) return null;
    rows.push({ target: known, id, section: section === null ? null : toCharacterSection(section), revision, statement, signature });
  }
  return new Set(rows.map(rowKey)).size === rows.length ? rows : null;
}
