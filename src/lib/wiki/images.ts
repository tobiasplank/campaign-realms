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
