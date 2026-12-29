/**
 * Showing encrypted portraits (plan section 6.6). A file of its own, so
 * pages with pictures load it without everything that reads and saves
 * characters (`client.ts`).
 */
import { apiFetch } from '../api/request';
import { base64ToBytes } from '../crypto/encoding';
import { decryptPortrait } from '../crypto/keyWrap';
import { pictureBlob } from '../images/pictureBlob';

export const PORTRAIT_BUCKET = 'character-avatars';
/** Upper bound of a decrypted portrait before it is decoded */
export const MAX_PORTRAIT_BYTES = 512 * 1024;
export const MAX_PORTRAIT_EDGE = 1024;

/**
 * Downloads and decrypts a portrait; returns the picture, or null when the
 * file is missing, damaged or not a reasonable image.
 */
export async function loadPortrait(portrait: { path: string; key: string }): Promise<Blob | null> {
  try {
    const response = await apiFetch(`/api/assets/${PORTRAIT_BUCKET}/${portrait.path}`);
    if (!response.ok) return null;
    const encrypted = new Uint8Array(await response.arrayBuffer());
    if (encrypted.length > MAX_PORTRAIT_BYTES + 64) return null;
    const bytes = await decryptPortrait(encrypted, base64ToBytes(portrait.key));
    const blob = pictureBlob(bytes);
    const bitmap = await createImageBitmap(blob);
    const fits = bitmap.width <= MAX_PORTRAIT_EDGE && bitmap.height <= MAX_PORTRAIT_EDGE;
    bitmap.close();
    return fits ? blob : null;
  } catch {
    return null;
  }
}

/** The same as an object URL */
export async function loadPortraitUrl(portrait: { path: string; key: string }): Promise<string | null> {
  const blob = await loadPortrait(portrait);
  return blob && URL.createObjectURL(blob);
}
