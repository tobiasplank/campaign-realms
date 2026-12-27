/**
 * What browser and server send each other about figures on maps (plan
 * 20261227_plan_map_figures.md, section 5). The server sees numbers, sizes,
 * ciphertext and which character was moved on which copy, never where to.
 */
import { isInt, isUuid, objectWith } from '../../validate';
import { FOG_BODY_BYTES, FOG_GROUPS_MAX, parseSealed, parseSealedFogs, type Sealed, type SealedFog } from '../fog/wire';
import type { TakenMove } from './moves';
import { FIGURE_SIZES, MOVE_SIZES } from './seal';

/** A stroke of the fog, the board and twelve copies at their largest in Base64, and the moves taken over */
export const FIGURES_BODY_BYTES = FOG_BODY_BYTES + 13 * 90 * 1024 + 80 * 1024;
export const MOVE_BODY_BYTES = 4 * 1024;
export const TAKEN_MAX = 500;
const REVISION_MAX = 999_999_999;
/** As in the head of a view */
const KEY_NUMBER_MAX = 99_999;

export interface SealedCopy {
  /** The map without fog, otherwise a view */
  sheet: string;
  /** Revision of the group's fog after this step */
  fog: number | null;
  /** Null as before, `{}` none (any more), otherwise a new one with the number of its key */
  seen: null | Record<string, never> | (Sealed & { key: number });
}

/** One step of the figures of a map, with a stroke of the fog or without: all of it or nothing */
export interface SaveFigures {
  mapId: string;
  board: Sealed & { id: string; revision: number };
  /** Every view of the map, or the map itself */
  copies: SealedCopy[];
  taken: TakenMove[];
  fog: SealedFog[] | null;
  /** Players' moves on copies this step ends go with them; false: 409 while there are any */
  dropMoves: boolean;
}

function parseSeen(value: unknown): SealedCopy['seen'] | undefined {
  if (value === null) return null;
  const raw = objectWith(value, ['key', 'iv', 'ciphertext']);
  if (!raw) return undefined;
  if (Object.keys(raw).length === 0) return {};
  const sealed = parseSealed(raw.iv, raw.ciphertext, FIGURE_SIZES);
  return sealed && isInt(raw.key, 0, KEY_NUMBER_MAX) ? { key: raw.key, ...sealed } : undefined;
}

function parseCopies(value: unknown): SealedCopy[] | null {
  if (!Array.isArray(value) || value.length < 1 || value.length > FOG_GROUPS_MAX) return null;
  const copies: SealedCopy[] = [];
  for (const entry of value) {
    const raw = objectWith(entry, ['sheet', 'fog', 'seen']);
    const seen = raw && parseSeen(raw.seen);
    if (!raw || seen === undefined || !isUuid(raw.sheet) || !(raw.fog === null || isInt(raw.fog, 1, REVISION_MAX)) || copies.some(({ sheet }) => sheet === raw.sheet)) return null;
    copies.push({ sheet: raw.sheet, fog: raw.fog, seen });
  }
  return copies;
}

function parseTaken(value: unknown): TakenMove[] | null {
  if (!Array.isArray(value) || value.length > TAKEN_MAX) return null;
  const taken = value.flatMap((entry) => {
    const raw = objectWith(entry, ['sheet', 'character', 'move']);
    return raw && isUuid(raw.sheet) && isUuid(raw.character) && isUuid(raw.move) ? [{ sheet: raw.sheet, character: raw.character, move: raw.move }] : [];
  });
  return taken.length === value.length ? taken : null;
}

export const SAVE_FIGURES_KEYS = ['mapId', 'board', 'copies', 'taken', 'fog', 'dropMoves'] as const;

export function parseSaveFigures(value: unknown): SaveFigures | null {
  const raw = objectWith(value, SAVE_FIGURES_KEYS);
  const head = raw && objectWith(raw.board, ['id', 'revision', 'iv', 'ciphertext']);
  if (!raw || !head || !isUuid(raw.mapId) || !isUuid(head.id) || !isInt(head.revision, 1, REVISION_MAX) || typeof raw.dropMoves !== 'boolean') return null;
  const [sealed, copies, taken] = [parseSealed(head.iv, head.ciphertext, FIGURE_SIZES), parseCopies(raw.copies), parseTaken(raw.taken)];
  const fog = raw.fog === null ? null : parseSealedFogs(raw.fog);
  if (!sealed || !copies || !taken || (raw.fog !== null && !fog)) return null;
  return { mapId: raw.mapId, board: { id: head.id, revision: head.revision, ...sealed }, copies, taken, fog, dropMoves: raw.dropMoves };
}

/** A player puts the figure of their own character somewhere */
export interface SendMove extends Sealed {
  sheet: string;
  character: string;
  /** Number of the key of the copy it is made on */
  key: number;
}

export function parseSendMove(value: unknown): SendMove | null {
  const raw = objectWith(value, ['sheet', 'character', 'key', 'iv', 'ciphertext']);
  const sealed = raw && parseSealed(raw.iv, raw.ciphertext, MOVE_SIZES);
  return raw && sealed && isUuid(raw.sheet) && isUuid(raw.character) && isInt(raw.key, 0, KEY_NUMBER_MAX) ? { sheet: raw.sheet, character: raw.character, key: raw.key, ...sealed } : null;
}
