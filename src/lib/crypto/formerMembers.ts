/**
 * What members who deleted their account signed (plan
 * documentation/20261225_plan_account_deletion.md, section 9). Their public
 * keys stay for 30 days. In that time the server checks each signature once
 * and a DM's browser confirms the row with a signature of its own; afterwards
 * the row is judged by that confirmation. Only what the server found right and
 * nobody confirmed in time can be vouched for later, with a statement that
 * says so.
 *
 * The confirmation names the row, the sha256 of the message the author had
 * signed and what the server tells about the author, so none of it can be
 * moved to another row or changed afterwards.
 */
import { base64ToBytes, bytesToBase64, joinFields, toBufferSource, utf8ToBytes } from './encoding';
import { signHybrid, verifyHybrid, type SignatureDomain } from './signing';
import type { SigningPrivateKeys, SigningPublicKeys } from './types';

export const FORMER_TARGETS = ['content', 'entry', 'approval', 'section'] as const;
export type FormerTarget = (typeof FORMER_TARGETS)[number];

export const ORIGIN_STATES = ['confirmed', 'vouched', 'unconfirmed', 'damaged'] as const;
export type OriginState = (typeof ORIGIN_STATES)[number];
/** What a DM can say about a row */
export type OriginStatement = Extract<OriginState, 'confirmed' | 'vouched'>;

/** One signed row: `section` only of sheets, `revision` only of content and sheets */
export interface FormerRowRef {
  target: FormerTarget;
  campaignId: string;
  id: string;
  section: string | null;
  revision: number | null;
  /** Only of inventory entries: not in the author's signature, so the confirmation fixes them */
  authorRole: string | null;
  distributionId: string | null;
}

/** What the server says about a row whose author is gone or going */
export interface Origin {
  state: OriginState;
  /** The campaign the confirmation names; the signature fixes it */
  campaignId: string;
  /** sha256 of what the author signed, base64 */
  messageHash: string | null;
  /** Base64; only with 'confirmed' and 'vouched' */
  signature: string | null;
  by: { id: string; name: string; signingKeys: SigningPublicKeys | null } | null;
}

/** How a row's origin was proved; 'unconfirmed' is for reading only */
export type Proof = 'author' | 'confirmed' | 'vouched' | 'unconfirmed';

export const hashMessage = async (message: Uint8Array): Promise<string> => bytesToBase64(new Uint8Array(await crypto.subtle.digest('SHA-256', toBufferSource(message))));

const statementMessage = (row: FormerRowRef, statement: OriginStatement, messageHash: string): Uint8Array =>
  joinFields([
    ...[statement, row.target, row.campaignId, row.id, row.section ?? '', row.revision === null ? '' : String(row.revision), row.authorRole ?? '', row.distributionId ?? ''].map(utf8ToBytes),
    base64ToBytes(messageHash),
  ]);

export const signOrigin = (row: FormerRowRef, statement: OriginStatement, messageHash: string, keys: SigningPrivateKeys): string =>
  bytesToBase64(signHybrid('former-member', statementMessage(row, statement, messageHash), keys));

export function verifyOriginSignature(row: FormerRowRef, statement: OriginStatement, messageHash: string, signature: string, keys: SigningPublicKeys): boolean {
  try {
    return verifyHybrid('former-member', statementMessage(row, statement, messageHash), base64ToBytes(signature), keys);
  } catch {
    return false;
  }
}

/** The row as its reader holds it */
export interface SignedRow {
  domain: SignatureDomain;
  message: Uint8Array;
  /** Base64, empty once the author's keys are gone */
  signature: string;
}

/**
 * Whether the row is what somebody of the campaign wrote; null when not. The
 * author's own signature counts as long as there are keys for it.
 */
export async function proveOrigin(signed: SignedRow, author: SigningPublicKeys | null, origin?: Origin | null, row?: FormerRowRef): Promise<Proof | null> {
  if (author && signed.signature) return verifyHybrid(signed.domain, signed.message, base64ToBytes(signed.signature), author) ? 'author' : null;
  // With a signature nobody can check it is no row of a former member
  if (!origin || !row || signed.signature || origin.state === 'damaged') return null;
  if (!origin.messageHash || (await hashMessage(signed.message)) !== origin.messageHash) return null;
  // A row that was only checked has no proof but the encryption
  if (origin.state === 'unconfirmed') return 'unconfirmed';
  if (!origin.signature || !origin.by?.signingKeys) return null;
  return verifyOriginSignature(row, origin.state, origin.messageHash, origin.signature, origin.by.signingKeys) ? origin.state : null;
}

/** What is known about a row of a former member whose keys are gone */
export interface FormerSigner {
  origin: Origin;
  row: FormerRowRef;
}
/** Who must have signed a row */
export type Signer = SigningPublicKeys | FormerSigner;

/** Whether the row is what `signer` stands for */
export const isSignedBy = async (signed: SignedRow, signer: Signer): Promise<boolean> =>
  'origin' in signer ? (await proveOrigin(signed, null, signer.origin, signer.row)) !== null : (await proveOrigin(signed, signer)) !== null;

/**
 * Whom to check a row against: its author, or once the signature is gone what
 * is known about the row. Null when neither is there.
 */
export function signerOf(signature: string, author: SigningPublicKeys | null | undefined, origin: Origin | null | undefined, row: Omit<FormerRowRef, 'campaignId'>): Signer | null {
  if (signature !== '') return author ?? null;
  return origin ? { origin, row: { ...row, campaignId: origin.campaignId } } : null;
}

/** What a view says about a row that opened without its author's signature */
export interface FormerMark {
  state: Exclude<OriginState, 'damaged'>;
  /** The DM who confirmed it or vouched for it; empty when that account is gone too */
  by: string;
  /** Only of 'unconfirmed': hash of what opened, so a DM vouches for exactly that */
  seen?: string;
}

export function formerMark(signature: string, origin: Origin | null | undefined): FormerMark | null {
  if (signature !== '' || !origin || origin.state === 'damaged') return null;
  const { state, messageHash, by } = origin;
  return { state, by: by?.name ?? '', ...(state === 'unconfirmed' && messageHash ? { seen: messageHash } : {}) };
}

/** The mark as an opened row carries it */
export function markPart(signature: string, origin: Origin | null | undefined): { former?: FormerMark } {
  const former = formerMark(signature, origin);
  return former ? { former } : {};
}

/** A sheet's section as its confirmation names it */
export const sectionRow = (characterId: string, section: string, envelope: { revision: number }): Omit<FormerRowRef, 'campaignId'> => ({
  target: 'section',
  id: characterId,
  section,
  revision: envelope.revision,
  authorRole: null,
  distributionId: null,
});

/**
 * Whether something may act on an opened row: book from it, calculate with it,
 * hand something out. Nobody confirmed the origin of the others in time; they
 * are there to be read until a DM vouches for them.
 */
export const mayUse = (row: { former?: FormerMark }): boolean => row.former?.state !== 'unconfirmed';
