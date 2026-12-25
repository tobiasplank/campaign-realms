/**
 * What a person decided about the tiles of a package (`choice.json`, plan
 * documentation/20261221_plan_next_stage/08_pictures.md, phase 1): tiles that
 * are not used, the part of a picture shown as profile picture, and the day
 * the sheets were painted.
 */
import { hasOnly, isObject } from '../../src/lib/validate.ts';

/** Part of a picture, in shares of its width and height */
export interface Crop {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Choice {
  /** Tiles left out, as `<sheet>:<number>` */
  leave: ReadonlySet<string>;
  avatar: ReadonlyMap<string, Crop>;
  painted?: string;
}

/** Shares are written rounded, so the edge may be passed by a hair */
const EDGE = 1.001;
/** How far the sides of a profile picture may differ */
const SQUARE = 0.03;

const share = (value: unknown): value is number => typeof value === 'number' && value >= 0 && value <= 1;
const isDay = (value: unknown): value is string => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value));

function parseCrop(value: unknown): Crop | null {
  if (!isObject(value) || !hasOnly(value, ['x', 'y', 'width', 'height'])) return null;
  const { x, y, width, height } = value;
  if (!share(x) || !share(y) || !share(width) || !share(height) || width === 0 || height === 0) return null;
  return x + width > EDGE || y + height > EDGE ? null : { x, y, width: Math.min(width, 1 - x), height: Math.min(height, 1 - y) };
}

/** Reads a choice; throws with the place that is wrong, so a typo never passes as "nothing chosen" */
export function parseChoice(value: unknown): Choice {
  if (!isObject(value)) throw new Error('is no object');
  const unknown = Object.keys(value).filter((key) => !['leave', 'avatar', 'painted'].includes(key));
  if (unknown.length > 0) throw new Error(`does not know "${unknown.join('", "')}"`);
  const { leave = [], avatar = {}, painted } = value;
  if (!Array.isArray(leave) || !leave.every((tile: unknown): tile is string => typeof tile === 'string')) throw new Error('"leave" is no list of tiles');
  if (!isObject(avatar)) throw new Error('"avatar" is no object');
  if (painted !== undefined && !isDay(painted)) throw new Error('"painted" is no day (YYYY-MM-DD)');
  const crops = Object.entries(avatar).map(([tile, crop]): [string, Crop] => {
    const read = parseCrop(crop);
    if (!read) throw new Error(`the crop of ${tile} is no part of the picture`);
    return [tile, read];
  });
  return { leave: new Set(leave), avatar: new Map(crops), ...(painted !== undefined && { painted }) };
}

/** Tiles a choice names that no cut sheet has */
export const unknownTiles = ({ leave, avatar }: Choice, tiles: ReadonlySet<string>): string[] => [...new Set([...leave, ...avatar.keys()])].filter((tile) => !tiles.has(tile));

/** Whether a crop is a square of a picture of that size */
export const isSquare = (crop: Crop, { width, height }: { width: number; height: number }): boolean => Math.abs((crop.width * width) / (crop.height * height) - 1) <= SQUARE;
