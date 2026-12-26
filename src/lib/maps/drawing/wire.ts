/**
 * What browser and server send each other about drawings (plan
 * 20261224_plan_map_drawing.md, section 3). The server sees numbers, sizes
 * and ciphertext, never a part.
 */
import { base64ByteLength } from '../../characters/wire';
import { isInt, isUuid, objectWith } from '../../validate';
import { isMapPath } from '../map';
import { PIECES_MAX } from './pieces';

export interface SealedPiece {
  slot: number;
  /** One above the revision it was made from */
  revision: number;
  /** Base64 */
  iv: string;
  ciphertext: string;
}

/** Sizes as in the table campaign_map_pieces */
const SIZES = [1024, 4096, 16384, 65536];
const REVISION_MAX = 999_999_999;
/** All pieces of the largest drawing at once, in Base64 */
export const PIECES_BODY_BYTES = 6 * 1024 * 1024;

export function parseSealedPiece(value: unknown): SealedPiece | null {
  const raw = objectWith(value, ['slot', 'revision', 'iv', 'ciphertext']);
  if (!raw || !isInt(raw.slot, 0, PIECES_MAX - 1) || !isInt(raw.revision, 1, REVISION_MAX)) return null;
  if (typeof raw.iv !== 'string' || base64ByteLength(raw.iv, 12) !== 12) return null;
  if (typeof raw.ciphertext !== 'string' || !SIZES.includes(base64ByteLength(raw.ciphertext, 65536) ?? 0)) return null;
  return { slot: raw.slot, revision: raw.revision, iv: raw.iv, ciphertext: raw.ciphertext };
}

/** One to 64 pieces, each number once */
export function parseSealedPieces(value: unknown): SealedPiece[] | null {
  if (!Array.isArray(value) || value.length < 1 || value.length > PIECES_MAX) return null;
  const pieces = value.flatMap((one) => parseSealedPiece(one) ?? []);
  return pieces.length === value.length && new Set(pieces.map(({ slot }) => slot)).size === pieces.length ? pieces : null;
}

/** Revisions by piece number for the address, e.g. `3,0,1`: the server leaves out pieces the browser has */
export const knownText = (revisions: ReadonlyMap<number, number>): string =>
  Array.from({ length: Math.max(-1, ...revisions.keys()) + 1 }, (_, slot) => revisions.get(slot) ?? 0).join(',');

export function parseKnown(value: string | null): number[] | null {
  if (!value) return [];
  if (value.length > 11 * PIECES_MAX || !/^\d{1,9}(?:,\d{1,9})*$/.test(value)) return null;
  const known = value.split(',').map(Number);
  return known.length <= PIECES_MAX ? known : null;
}

/** Files of one picture; the largest map has about 30 */
const FILES_MAX = 100;
const parsePaths = (value: unknown): string[] | null => (Array.isArray(value) && value.length <= FILES_MAX && value.every(isMapPath) && new Set(value).size === value.length ? value : null);

export type DrawingAction =
  | { action: 'link'; drawingId: string; mapId: string }
  | { action: 'copy'; drawingId: string }
  /** The map stands at `revision` with the files `keep`; those in `replaced` go */
  | { action: 'tidy'; drawingId: string; mapId: string; revision: number; keep: string[]; replaced: string[] };

export function parseDrawingAction(value: unknown): DrawingAction | null {
  const raw = objectWith(value, ['action', 'drawingId', 'mapId', 'revision', 'keep', 'replaced']);
  if (!raw || !isUuid(raw.drawingId)) return null;
  if (raw.action === 'tidy') {
    const [keep, replaced] = [parsePaths(raw.keep), parsePaths(raw.replaced)];
    return isUuid(raw.mapId) && isInt(raw.revision, 1, REVISION_MAX) && keep && keep.length > 0 && replaced ? { action: 'tidy', drawingId: raw.drawingId, mapId: raw.mapId, revision: raw.revision, keep, replaced } : null;
  }
  if (raw.revision !== undefined || raw.keep !== undefined || raw.replaced !== undefined) return null;
  if (raw.action === 'link') return isUuid(raw.mapId) ? { action: 'link', drawingId: raw.drawingId, mapId: raw.mapId } : null;
  return raw.action === 'copy' && raw.mapId === undefined ? { action: 'copy', drawingId: raw.drawingId } : null;
}
