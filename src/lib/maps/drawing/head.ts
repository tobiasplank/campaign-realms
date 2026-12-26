/**
 * The head of a drawn map (plan 20261224_plan_map_drawing.md, section 3):
 * content of kind `map_drawing`, for DM roles only. It is written once, when
 * the drawing starts, and holds only the key of its pieces: a change of the
 * head would show in what members can read of the campaign, a change of a
 * piece doesn't. So everything that changes stands in the pieces.
 */
import { bytesToBase64 } from '../../crypto/encoding';
import { objectWith } from '../../validate';

export interface DrawingHead {
  v: 1;
  /** Base64 of 32 random bytes */
  key: string;
}

const KEY = /^[A-Za-z0-9+/]{43}=$/;

export function parseDrawingHead(value: unknown): DrawingHead | null {
  const raw = objectWith(value, ['v', 'key']);
  return raw?.v === 1 && typeof raw.key === 'string' && KEY.test(raw.key) ? { v: 1, key: raw.key } : null;
}

export const newDrawingHead = (random: (bytes: Uint8Array<ArrayBuffer>) => Uint8Array = (bytes) => crypto.getRandomValues(bytes)): DrawingHead => ({ v: 1, key: bytesToBase64(random(new Uint8Array(32))) });
