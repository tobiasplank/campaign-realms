/**
 * The head of the figures on a map (plan 20261227_plan_map_figures.md,
 * section 5): content of kind `map_board`, for DM roles only. Written once
 * with the first figure and never changed, as the head of a drawing: a change
 * would show in what members can read of the campaign.
 */
import { bytesToBase64 } from '../../crypto/encoding';
import { isUuid, objectWith } from '../../validate';

export interface BoardHead {
  v: 1;
  /** Id of the map */
  map: string;
  /** Base64 of 32 random bytes; the board and the tags of figures have keys derived from it */
  key: string;
}

const KEY = /^[A-Za-z0-9+/]{43}=$/;

export function parseBoardHead(value: unknown): BoardHead | null {
  const raw = objectWith(value, ['v', 'map', 'key']);
  return raw?.v === 1 && isUuid(raw.map) && typeof raw.key === 'string' && KEY.test(raw.key) ? { v: 1, map: raw.map.toLowerCase(), key: raw.key } : null;
}

export const newBoardHead = (map: string, random: (bytes: Uint8Array<ArrayBuffer>) => Uint8Array = (bytes) => crypto.getRandomValues(bytes)): BoardHead => ({ v: 1, map, key: bytesToBase64(random(new Uint8Array(32))) });
