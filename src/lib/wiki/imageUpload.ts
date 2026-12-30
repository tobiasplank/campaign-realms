/**
 * Scaling, encrypting and uploading images of campaign content (phase P4;
 * showing them: images.ts). Uploads go through /api/assets/upload, which
 * charges the campaign's quota.
 */
import { fetchWire } from '../api/client';
import { looseObject, str } from '../api/wire';
import { generateRawAesKey } from '../crypto/aes';
import { bytesToBase64 } from '../crypto/encoding';
import { encryptPortrait } from '../crypto/keyWrap';
import { encodePicture } from '../images/encode';
import { WIKI_IMAGE_LIMITS, type WikiImage } from './imagePayload';
import { BUCKET, WikiImageError } from './images';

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
  return { blob: await encodePicture(canvas, quality), width, height };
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
