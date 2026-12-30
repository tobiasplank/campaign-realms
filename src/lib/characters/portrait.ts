/**
 * Showing encrypted portraits (plan section 6.6). A file of its own, so
 * pages with pictures load it without everything that reads and saves
 * characters (`client.ts`).
 */
import { apiFetch } from '../api/request';
import { base64ToBytes } from '../crypto/encoding';
import { decryptPortrait } from '../crypto/keyWrap';
import { pictureBlob } from '../images/pictureBlob';
import type { PortraitRef } from '../rules/srd521/portrait';
import { WIKI_IMAGE_LIMITS } from '../wiki/imagePayload';

export const PORTRAIT_BUCKET = 'character-avatars';
/** Upper bound of a decrypted portrait before it is decoded */
export const MAX_PORTRAIT_BYTES = 512 * 1024;
export const MAX_PORTRAIT_EDGE = 1024;

/** Where a portrait lies: a file of its own, or a picture of the campaign that several places show (`shared`) */
export type PortraitFile = Pick<PortraitRef, 'path' | 'key' | 'shared'>;

/** Address and bounds of a portrait's file */
export const portraitSource = ({ path, shared }: PortraitFile): { url: string; bytes: number; edge: number } =>
  shared
    ? { url: `/api/assets/campaign-assets-secure/${path}`, bytes: WIKI_IMAGE_LIMITS.bytes, edge: WIKI_IMAGE_LIMITS.edge }
    : { url: `/api/assets/${PORTRAIT_BUCKET}/${path}`, bytes: MAX_PORTRAIT_BYTES, edge: MAX_PORTRAIT_EDGE };

/**
 * Downloads and decrypts a portrait; returns the picture, or null when the
 * file is missing, damaged or not a reasonable image.
 */
export async function loadPortrait(portrait: PortraitFile): Promise<Blob | null> {
  try {
    const source = portraitSource(portrait);
    const response = await apiFetch(source.url);
    if (!response.ok) return null;
    const encrypted = new Uint8Array(await response.arrayBuffer());
    if (encrypted.length > source.bytes + 64) return null;
    const bytes = await decryptPortrait(encrypted, base64ToBytes(portrait.key));
    const blob = pictureBlob(bytes);
    const bitmap = await createImageBitmap(blob);
    const fits = bitmap.width <= source.edge && bitmap.height <= source.edge;
    bitmap.close();
    return fits ? blob : null;
  } catch {
    return null;
  }
}

/** The same as an object URL */
export async function loadPortraitUrl(portrait: PortraitFile): Promise<string | null> {
  const blob = await loadPortrait(portrait);
  return blob && URL.createObjectURL(blob);
}
