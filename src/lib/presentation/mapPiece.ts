/**
 * A map on the table (plan 20261221_plan_next_stage/07b): a picture drawn for
 * this moment from what players may see (mapSheet.ts), with the names on it as
 * words of their own, so they stay sharp. The row it lies in is read by every
 * member: it names neither the map nor the group it was made for, and holds no
 * key of the map's own picture. It never stands in "Shown today".
 */
import { hasOnly, isObject, isText, isUuid, objectWith } from '../validate';
import { parseWikiImage, type WikiImage } from '../wiki/imagePayload';
import { isMoment } from './moment';

export const MAP_PIECE_LIMITS = {
  title: 120,
  /** As many places as a map has */
  places: 300,
  name: 120,
  /** Long side of the picture, in pixels */
  edge: 4096,
  /** The smallest part the DM can choose, as a share of a side */
  part: 0.02,
} as const;

/** A name on the map; it stands at a share of width and height */
export interface ShownPlace {
  x: number;
  y: number;
  name: string;
}

/** The part everyone looks at, in shares of width and height */
export interface MapPart {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface MapPiece {
  type: 'map';
  /** Made with the DM key from the map and the group: tells players nothing */
  id: string;
  at: string;
  image: Omit<WikiImage, 'alt'>;
  /** Changes with what is shown, made in the same way: so a DM's browser notices that the map has changed */
  state: string;
  title?: string;
  places?: ShownPlace[];
  /** Missing: all of it */
  part?: MapPart;
}

const isShare = (value: unknown, min = 0): value is number => typeof value === 'number' && value >= min && value <= 1;

function parsePlace(value: unknown): ShownPlace | null {
  const raw = objectWith(value, ['x', 'y', 'name']);
  return raw && isShare(raw.x) && isShare(raw.y) && isText(raw.name, MAP_PIECE_LIMITS.name) ? { x: raw.x, y: raw.y, name: raw.name } : null;
}

/** Rounding may push the far side a little over the rim */
const ROUNDED = 1e-3;

export function parsePart(value: unknown): MapPart | null {
  const raw = objectWith(value, ['x', 'y', 'width', 'height']);
  if (!raw || !isShare(raw.x) || !isShare(raw.y) || !isShare(raw.width, MAP_PIECE_LIMITS.part) || !isShare(raw.height, MAP_PIECE_LIMITS.part)) return null;
  if (raw.x + raw.width > 1 + ROUNDED || raw.y + raw.height > 1 + ROUNDED) return null;
  return { x: raw.x, y: raw.y, width: raw.width, height: raw.height };
}

export function parseMapPiece(value: unknown): MapPiece | null {
  if (!isObject(value) || value.type !== 'map' || !hasOnly(value, ['type', 'id', 'at', 'image', 'state', 'title', 'places', 'part'])) return null;
  const { id, at, state, title } = value;
  const image = parseWikiImage(value.image);
  if (!isUuid(id) || !isMoment(at) || !isUuid(state) || !image || 'alt' in image || (title !== undefined && !isText(title, MAP_PIECE_LIMITS.title))) return null;
  const part = value.part === undefined ? undefined : parsePart(value.part);
  if (part === null) return null;
  let places: ShownPlace[] | undefined;
  if (value.places !== undefined) {
    if (!Array.isArray(value.places) || value.places.length === 0 || value.places.length > MAP_PIECE_LIMITS.places) return null;
    const parsed = value.places.map(parsePlace);
    if (!parsed.every((place): place is ShownPlace => place !== null)) return null;
    places = parsed;
  }
  return { type: 'map', id, at, image, state, ...(title === undefined ? {} : { title }), ...(places ? { places } : {}), ...(part ? { part } : {}) };
}

export const samePart = (one: MapPart | undefined, other: MapPart | undefined): boolean =>
  one === other || (!!one && !!other && (['x', 'y', 'width', 'height'] as const).every((side) => Math.abs(one[side] - other[side]) < 5e-4));
