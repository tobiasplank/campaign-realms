/**
 * Keys of map tiles (plan 09, section 5). Every tile has a key of its own,
 * derived from the map's key and the tile's name: DM roles keep one key, and
 * once fog comes (phase 4) a player gets only the keys of open tiles. A
 * tile's key says nothing about the map's key or about another tile.
 *
 * A tile whose picture changes (fog burnt into it) is locked under another
 * map key, so handing out the key of a new picture never opens an old one.
 */
import { decryptAesGcm, encryptAesGcm } from '../crypto/aes';
import { base64ToBytes, bytesToBase64, utf8ToBytes } from '../crypto/encoding';
import { hkdfSha256 } from '../crypto/kdf';
import { tileName, type TileAt } from './tiles';

const CONTEXT = 'campaign-realms/map-tile/v1';
const IV_BYTES = 12;
const TAG_BYTES = 16;
/** What locking adds to a tile's size */
export const LOCK_BYTES = IV_BYTES + TAG_BYTES;

/** Bound to key and ciphertext, so the server can't swap tiles unnoticed */
const context = (tile: TileAt): Uint8Array => utf8ToBytes(`${CONTEXT}/${tileName(tile)}`);

export async function tileKey(mapKey: Uint8Array, tile: TileAt): Promise<Uint8Array> {
  if (mapKey.length !== 32) throw new Error('map key length');
  return hkdfSha256(mapKey, new Uint8Array(), context(tile));
}

/** IV and ciphertext in one piece */
export async function lockTile(key: Uint8Array, tile: TileAt, picture: Uint8Array): Promise<Uint8Array> {
  const { iv, ciphertext } = await encryptAesGcm(key, picture, context(tile));
  const body = base64ToBytes(ciphertext);
  const locked = new Uint8Array(IV_BYTES + body.length);
  locked.set(base64ToBytes(iv));
  locked.set(body, IV_BYTES);
  return locked;
}

/** The tile's picture, or null when key, name or bytes don't belong together */
export async function openTile(key: Uint8Array, tile: TileAt, locked: Uint8Array): Promise<Uint8Array | null> {
  if (locked.length <= LOCK_BYTES) return null;
  try {
    return await decryptAesGcm(key, { iv: bytesToBase64(locked.subarray(0, IV_BYTES)), ciphertext: bytesToBase64(locked.subarray(IV_BYTES)) }, context(tile));
  } catch {
    return null;
  }
}
