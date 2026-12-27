/**
 * The fog of a group as DM roles edit it (plan 20261225_plan_map_fog.md,
 * sections 3 and 7): what they want players to see, what players have until
 * now, and the pictures that show it. Everything a save starts from stands in
 * this one row, so its revision guards all of it. Pure.
 */
import { base64ToBytes, bytesToBase64 } from '../../crypto/encoding';
import { BASE64, isInt, objectWith } from '../../validate';
import { isMapPath } from '../map';
import { MAP_EDGE_MAX, type MapSize } from '../tiles';
import { coveredMask, packedCells, unpackedCells, type FogMask } from './mask';
import { filesJson, parseViewFiles, type ViewFile } from './view';

export interface FogPayload {
  v: 1;
  /** First file of the map's picture the view was made from; with another one it has to be made anew */
  picture: string;
  /** What DM roles want */
  wanted: FogMask;
  /** What players have; on its way to `wanted` step by step */
  stored: FogMask;
  /** The pictures of `stored` */
  files: ViewFile[];
}

const cellsJson = ({ open }: FogMask): string => bytesToBase64(packedCells(open));

/** What is packed and sealed */
export function fogJson({ v, picture, wanted, stored, files }: FogPayload): unknown {
  const [want, have] = [cellsJson(wanted), cellsJson(stored)];
  // Equal most of the time; then it stands there once
  return { v, picture, width: wanted.size.width, height: wanted.size.height, wanted: want, stored: want === have ? null : have, files: filesJson(files) };
}

function parseCells(value: unknown, size: MapSize): FogMask | null {
  const empty = coveredMask(size);
  if (typeof value !== 'string' || value.length > empty.open.length || !BASE64.test(value)) return null;
  const open = unpackedCells(base64ToBytes(value), empty.open.length);
  return open && { ...empty, open };
}

export function parseFog(value: unknown): FogPayload | null {
  const raw = objectWith(value, ['v', 'picture', 'width', 'height', 'wanted', 'stored', 'files']);
  if (!raw || raw.v !== 1 || !isMapPath(raw.picture) || !isInt(raw.width, 1, MAP_EDGE_MAX) || !isInt(raw.height, 1, MAP_EDGE_MAX)) return null;
  const size = { width: raw.width, height: raw.height };
  const wanted = parseCells(raw.wanted, size);
  const stored = raw.stored === null ? wanted : parseCells(raw.stored, size);
  const files = parseViewFiles(raw.files);
  return wanted && stored && files ? { v: 1, picture: raw.picture, wanted, stored, files } : null;
}

/** The mask on a picture of another size, counted from the same corner */
export function onSize(mask: FogMask, size: MapSize): FogMask {
  if (mask.size.width === size.width && mask.size.height === size.height) return mask;
  const next = coveredMask(size);
  const columns = Math.min(mask.columns, next.columns);
  for (let row = 0; row < Math.min(mask.rows, next.rows); row += 1) next.open.set(mask.open.subarray(row * mask.columns, row * mask.columns + columns), row * next.columns);
  return next;
}

export const sameCells = (one: FogMask, other: FogMask): boolean => one.open.length === other.open.length && one.open.every((value, index) => value === other.open[index]);

/** Players don't have yet what DM roles want, or have it from an older picture */
export const isBehind = ({ wanted, stored, picture }: FogPayload, now: string): boolean => picture !== now || !sameCells(wanted, stored);
