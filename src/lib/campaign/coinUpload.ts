/** Uploading own coin pictures (DM roles, in the currency editor); showing them is part of currencyStore.ts, which many pages load */
import { fetchWire } from '../api/client';
import { looseObject, str } from '../api/wire';
import { generateRawAesKey } from '../crypto/aes';
import { bytesToBase64 } from '../crypto/encoding';
import { encryptPortrait } from '../crypto/keyWrap';
import { encodePicture } from '../images/encode';
import { IMAGE_BUCKET } from './currencyStore';

const IMAGE_EDGE = 128;

/** Scales an image file to a square WebP of 128 px (cover) */
async function toCoinWebp(file: Blob): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const side = Math.min(bitmap.width, bitmap.height);
  const canvas = document.createElement('canvas');
  canvas.width = IMAGE_EDGE;
  canvas.height = IMAGE_EDGE;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('canvas unavailable');
  context.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, IMAGE_EDGE, IMAGE_EDGE);
  bitmap.close();
  return encodePicture(canvas, 0.85);
}

export class CoinImageError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** DM roles: uploads an own coin image; returns where it lies and its key */
export async function uploadCoinImage(campaignId: string, file: Blob): Promise<{ path: string; key: string }> {
  const webp = await toCoinWebp(file);
  const key = generateRawAesKey();
  const encrypted = await encryptPortrait(new Uint8Array(await webp.arrayBuffer()), key);
  const form = new FormData();
  form.append('bucket', IMAGE_BUCKET);
  form.append('campaignId', campaignId);
  form.append('file', new File([encrypted.slice().buffer], 'coin.bin', { type: 'application/octet-stream' }));
  const body = await fetchWire('/api/assets/upload', { method: 'POST', body: form }, looseObject({ path: str }), (status, message) => new CoinImageError(status, message ?? String(status)));
  return { path: body.path, key: bytesToBase64(key) };
}
