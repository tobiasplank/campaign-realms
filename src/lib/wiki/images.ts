/**
 * Images of wiki entries (phase P4). An image is scaled and turned into WebP
 * in the browser, encrypted with a key of its own and uploaded as opaque
 * bytes; the key lives in the entry or in the image's fragment, so only the
 * image's audience can see it. Uploads go through /api/assets/upload, which
 * charges the campaign's quota.
 */
import { apiFetch } from '../api/request';
import { generateRawAesKey } from '../crypto/aes';
import { base64ToBytes, bytesToBase64 } from '../crypto/encoding';
import { decryptPortrait, encryptPortrait } from '../crypto/keyWrap';
import { fetchWire } from '../api/client';
import { looseObject, str } from '../api/wire';
import { parseWikiImage, WIKI_IMAGE_LIMITS, type WikiImage } from './imagePayload';

export { parseWikiImage, WIKI_IMAGE_LIMITS, type WikiImage };

const BUCKET = 'campaign-assets-secure';

export interface ScaledImage {
  blob: Blob;
  width: number;
  height: number;
}

/** Scales an image to at most `edge` px on its long side, as WebP */
export async function toWebp(file: Blob, edge: number, quality = 0.85): Promise<ScaledImage> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, edge / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('canvas unavailable');
  context.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/webp', quality));
  if (!blob) throw new Error('encoding failed');
  return { blob, width, height };
}

export class WikiImageError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/**
 * Encrypts and uploads an image; the result goes into the entry or a
 * fragment. DM roles any picture, players only small ones for their text
 * items (`reserve_media`).
 */
export async function uploadWikiImage(campaignId: string, file: Blob, edge: number = WIKI_IMAGE_LIMITS.edge): Promise<WikiImage> {
  return uploadScaledImage(campaignId, await toWebp(file, edge));
}

/** Encrypts and uploads an image that is scaled already */
export async function uploadScaledImage(campaignId: string, { blob, width, height }: ScaledImage): Promise<WikiImage> {
  if (blob.size > WIKI_IMAGE_LIMITS.bytes) throw new WikiImageError(413, '');
  const key = generateRawAesKey();
  const encrypted = await encryptPortrait(new Uint8Array(await blob.arrayBuffer()), key);
  const form = new FormData();
  form.append('bucket', BUCKET);
  form.append('campaignId', campaignId);
  form.append('file', new File([encrypted.slice().buffer], 'image.bin', { type: 'application/octet-stream' }));
  const { path } = await fetchWire('/api/assets/upload', { method: 'POST', body: form }, looseObject({ path: str }), (status, message) => new WikiImageError(status, message ?? ''));
  return { path, key: bytesToBase64(key), width, height };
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
      return URL.createObjectURL(new Blob([bytes.slice().buffer], { type: 'image/webp' }));
    } catch {
      return null;
    }
  })();
  cache.set(image.path, loading);
  return loading;
}
