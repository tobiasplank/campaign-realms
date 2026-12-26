/**
 * Papers on the table of a trade, as they travel (plan
 * 20261221_plan_next_stage/07, phase 3; migration trade_papers). Beside the
 * coins and items a player lays documents they hold alone. The other side
 * learns that there is a paper and what is written on its outside, sealed as
 * a label of always the same size; which document it is, only the side that
 * laid it down and the DM roles hear. Nobody gets a key of the document here.
 * Shared by browser and server, so it only checks shapes.
 */
import { base64ByteLength } from '../characters/wire';
import { arr, int, nullable, obj, oneOf, record, str, bool, type Parser } from '../api/wire';
import { HYBRID_WRAPPED_BYTES } from '../crypto/keyWrap';
import { signingKeysWire } from '../crypto/keysWire';
import { HYBRID_SIGNATURE_BYTES } from '../crypto/signing';
import type { SealedInventoryChange } from '../crypto/inventory';
import type { SigningPublicKeys } from '../crypto/types';
import { hasOnly, isObject, isUuid } from '../validate';
import type { TradeSide } from './tradeWire';

/** Most papers one side lays down; the database has the same limit */
export const PAPERS_MAX = 5;
/** A label is always padded to this size, so its length tells nothing */
export const LABEL_BYTES = 1024;

export interface LaidPaperWrite extends SealedInventoryChange {
  id: string;
  documentId: string;
  textId: string;
  fromWrappedKey: string;
  toWrappedKey: string;
  dmWrappedKey: string;
  dmKeyVersion: number;
}

export interface StoredTradePaper {
  id: string;
  tradeId: string;
  /** The state of the trade it lies beside, as its inventory entries name it */
  distributionId: string;
  side: TradeSide;
  /** The character on that side */
  giverId: string;
  /** Null for the other side, and once the document is deleted (`gone`) */
  documentId: string | null;
  gone: boolean;
  sealed: SealedInventoryChange;
  authorId: string | null;
  /** The label's key as it is wrapped for the caller */
  wrappedKey: string;
  /** Set for DM roles, whose copy it is then */
  dmKeyVersion: number | null;
}

export interface TradePapersAnswer {
  papers: StoredTradePaper[];
  /** Signing keys of whoever laid them down */
  authors: Record<string, SigningPublicKeys>;
}

const KEYS = ['id', 'documentId', 'textId', 'iv', 'ciphertext', 'signature', 'fromWrappedKey', 'toWrappedKey', 'dmWrappedKey', 'dmKeyVersion'];

const sized = (value: unknown, bytes: number): value is string => typeof value === 'string' && base64ByteLength(value, bytes) === bytes;

function parseLaidPaper(value: unknown): LaidPaperWrite | null {
  if (!isObject(value) || !hasOnly(value, KEYS)) return null;
  const { id, documentId, textId, iv, ciphertext, signature, fromWrappedKey, toWrappedKey, dmWrappedKey, dmKeyVersion } = value;
  if (!isUuid(id) || !isUuid(documentId) || !isUuid(textId) || documentId === textId) return null;
  if (!sized(iv, 12) || !sized(ciphertext, LABEL_BYTES) || !sized(signature, HYBRID_SIGNATURE_BYTES)) return null;
  if (!sized(fromWrappedKey, HYBRID_WRAPPED_BYTES) || !sized(toWrappedKey, HYBRID_WRAPPED_BYTES) || !sized(dmWrappedKey, HYBRID_WRAPPED_BYTES)) return null;
  if (typeof dmKeyVersion !== 'number' || !Number.isInteger(dmKeyVersion) || dmKeyVersion < 1) return null;
  return { id, documentId, textId, iv, ciphertext, signature, fromWrappedKey, toWrappedKey, dmWrappedKey, dmKeyVersion };
}

/** All papers of one side; null when anything is odd. An empty list takes the own ones back. */
export function parseLaidPapers(value: unknown): LaidPaperWrite[] | null {
  if (!Array.isArray(value) || value.length > PAPERS_MAX) return null;
  const papers = value.map(parseLaidPaper);
  if (!papers.every((paper) => paper !== null)) return null;
  return new Set(papers.map((paper) => paper.documentId)).size === papers.length ? papers : null;
}

/** `p_papers` of public.open_character_trade and public.revise_character_trade */
export const toLaidPapers = (papers: readonly LaidPaperWrite[]) => papers.map((paper) => ({ ...paper }));

const storedPaperWire: Parser<StoredTradePaper> = obj({
  id: str,
  tradeId: str,
  distributionId: str,
  side: oneOf(['from', 'to'] as const),
  giverId: str,
  documentId: nullable(str),
  gone: bool,
  sealed: obj({ iv: str, ciphertext: str, signature: str }),
  authorId: nullable(str),
  wrappedKey: str,
  dmKeyVersion: nullable(int),
});

export const tradePapersFields = { papers: arr(storedPaperWire), paperAuthors: record(signingKeysWire) };

