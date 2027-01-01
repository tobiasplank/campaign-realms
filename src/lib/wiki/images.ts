/**
 * Images of wiki entries (phase P4). An image is scaled and turned into WebP
 * in the browser, encrypted with a key of its own and uploaded as opaque
 * bytes; the key lives in the entry or in the image's fragment, so only the
 * image's audience can see it. Storing one: imageUpload.ts, which only editors
 * load.
 */
import { apiFetch } from '../api/request';
import { base64ToBytes } from '../crypto/encoding';
import { decryptPortrait } from '../crypto/keyWrap';
import { pictureBlob } from '../images/pictureBlob';
import { parseWikiImage, WIKI_IMAGE_LIMITS, type WikiImage } from './imagePayload';

export { parseWikiImage, WIKI_IMAGE_LIMITS, type WikiImage };

export const BUCKET = 'campaign-assets-secure';

export class WikiImageError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export async function deleteWikiImage(path: string): Promise<void> {
  await apiFetch(`/api/assets/${BUCKET}/${path}`, { method: 'DELETE' }).catch(() => undefined);
}

/**
 * Before a save: while a taken-over campaign is protected, a removed picture
 * of somebody else only waits to be deleted, and one that comes back (an undo
 * in the editor) must not go. Throws when that is not sure; then nothing may
 * be stored that uses it.
 */
export async function keepWikiImages(before: Iterable<string>, after: Iterable<string>): Promise<void> {
  const old = new Set(before);
  for (const path of new Set(after)) {
    if (old.has(path)) continue;
    const response = await apiFetch(`/api/assets/${BUCKET}/${path}`, { method: 'POST' });
    if (!response.ok) throw new Error(`Keeping a picture failed (${response.status})`);
  }
}

/** After a save: pictures no longer used go */
export async function dropWikiImages(before: Iterable<string>, after: Iterable<string>): Promise<void> {
  const now = new Set(after);
  for (const path of new Set(before)) if (!now.has(path)) await deleteWikiImage(path);
}

const cache = new Map<string, Promise<string | null>>();

/** Downloads and decrypts an image once per page; an object URL or null */
export function loadWikiImageUrl(image: Pick<WikiImage, 'path' | 'key'>): Promise<string | null> {
  const cached = cache.get(image.path);
  if (cached) return cached;
  const loading = (async () => {
    try {
      const response = await apiFetch(`/api/assets/${BUCKET}/${image.path}`);
      if (!response.ok) return null;
      const encrypted = new Uint8Array(await response.arrayBuffer());
      if (encrypted.length > WIKI_IMAGE_LIMITS.bytes + 64) return null;
      const bytes = await decryptPortrait(encrypted, base64ToBytes(image.key));
      return URL.createObjectURL(pictureBlob(bytes));
    } catch {
      return null;
    }
  })();
  cache.set(image.path, loading);
  return loading;
}
