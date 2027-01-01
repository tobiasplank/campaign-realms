/**
 * Drawings in the browser (plan 20261224_plan_map_drawing.md, section 3):
 * the campaign's drawings, and the pieces of one, sealed and opened here.
 * DM roles only; the server checks.
 */
import { fetchWire } from '../../api/client';
import { arr, int, looseObject, narrowed, nullable, obj, str } from '../../api/wire';
import type { DrawingEntry } from './merge';
import type { FieldStamps } from './pending';
import { unpackPiece } from './pieces';
import { openPiece, sealPiece } from './seal';
import type { StampedSettings } from './settings';
import { knownText, parseSealedPiece, type DrawingAction, type SealedPiece } from './wire';

export class DrawingRequestError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** A stored piece doesn't open or is older than one seen before; writing on would lose what stands in it */
export class DrawingDamagedError extends Error {
  constructor() {
    super('drawing damaged');
    this.name = 'DrawingDamagedError';
  }
}

export interface LoadedPiece {
  slot: number;
  revision: number;
  /** Packed bytes, for `roomLeft` */
  size: number;
  entries: DrawingEntry[];
  stamps: ReadonlyMap<string, FieldStamps>;
  settings: StampedSettings | null;
}

export interface ReadyPiece {
  slot: number;
  revision: number;
  content: Uint8Array;
}

/** Where the pieces of one open drawing come from and go to */
export interface PieceStore {
  /** Pieces whose revision is another one than the known */
  load: (known: ReadonlyMap<number, number>) => Promise<LoadedPiece[]>;
  /** All of them or none */
  save: (pieces: readonly ReadyPiece[]) => Promise<void>;
}

const toError = (status: number, message: string | undefined) => new DrawingRequestError(status, message ?? '');
const urlOf = (campaignId: string) => `/api/campaigns/${campaignId}/map-drawings`;
/** Browsers take at most 64 KiB of such requests at once */
const KEPT_MAX = 48 * 1024;
const send = (campaignId: string, method: 'PUT' | 'POST', content: object) => {
  const body = JSON.stringify(content);
  // A small save still arrives when the page is closed over it
  return fetchWire(urlOf(campaignId), { method, body, keepalive: body.length <= KEPT_MAX }, looseObject({}), toError, { requireSuccess: true });
};

const parseList = looseObject({ drawings: arr(obj({ id: str, mapId: nullable(str) })) });
const parsePieces = looseObject({ pieces: arr(narrowed(parseSealedPiece)) });

/** Every drawing of the campaign with the finished map it made */
export const fetchDrawings = async (campaignId: string): Promise<{ id: string; mapId: string | null }[]> => (await fetchWire(urlOf(campaignId), undefined, parseList, toError, { requireSuccess: true })).drawings;

const parseFiles = looseObject({ files: arr(obj({ id: str, mapId: str, files: int, old: int })) });

/** Stored files of every finished map, and how many of them are older than a day */
export const fetchDrawnFiles = async (campaignId: string): Promise<{ id: string; mapId: string; files: number; old: number }[]> => (await fetchWire(`${urlOf(campaignId)}?files=1`, undefined, parseFiles, toError, { requireSuccess: true })).files;

/** Names the finished map, or keeps the stored state as one to go back to */
export const sendDrawingAction = async (campaignId: string, action: DrawingAction): Promise<void> => void (await send(campaignId, 'POST', action));

async function fetchPieces(campaignId: string, drawingId: string, key: string, which: Record<string, string>): Promise<LoadedPiece[]> {
  const query = new URLSearchParams({ drawing: drawingId, ...which });
  const { pieces } = await fetchWire(`${urlOf(campaignId)}?${query}`, undefined, parsePieces, toError, { requireSuccess: true });
  return Promise.all(
    pieces.map(async (piece) => {
      const content = await openPiece(key, { campaignId, drawingId, slot: piece.slot, revision: piece.revision }, piece);
      const payload = content && (await unpackPiece(content));
      if (!payload) throw new DrawingDamagedError();
      return { slot: piece.slot, revision: piece.revision, size: content.length, ...payload };
    }),
  );
}

/** Title and size of a drawing without its parts; null while nothing is stored */
export const fetchDrawingSettings = async (campaignId: string, drawingId: string, key: string): Promise<StampedSettings | null> => (await fetchPieces(campaignId, drawingId, key, { piece: '0' }))[0]?.settings ?? null;

/** `key` from the drawing's head */
export function pieceStore(campaignId: string, drawingId: string, key: string): PieceStore {
  const at = (slot: number, revision: number) => ({ campaignId, drawingId, slot, revision });
  return {
    load: (known) => fetchPieces(campaignId, drawingId, key, { known: knownText(known) }),
    save: async (pieces) => {
      const sealed = await Promise.all(pieces.map(async ({ slot, revision, content }): Promise<SealedPiece> => ({ slot, revision, ...(await sealPiece(key, at(slot, revision), content)) })));
      await send(campaignId, 'PUT', { drawingId, pieces: sealed });
    },
  };
}
