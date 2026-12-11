/**
 * Images of wiki entries (phase P4). An image is scaled and turned into WebP
 * in the browser, encrypted with a key of its own and uploaded as opaque
 * bytes; the key lives in the entry or in the image's fragment, so only the
 * image's audience can see it. Uploads go through /api/assets/upload, which
 * charges the campaign's quota.
 */
import { generateRawAesKey } from '../crypto/aes';
import { base64ToBytes, bytesToBase64 } from '../crypto/encoding';
import { decryptPortrait, encryptPortrait } from '../crypto/keyWrap';

export interface WikiImage {
  /** Object path in the secure bucket: `<uploader id>/<uuid>.bin` */
  path: string;
  /** Base64 AES key of the encrypted file */
  key: string;
  alt?: string;
  width: number;
  height: number;
}

export const WIKI_IMAGE_LIMITS = { alt: 200, edge: 1600, gallery: 48, bytes: 4 * 1024 * 1024 } as const;

const BUCKET = 'campaign-assets-secure';
const PATH = /^[0-9a-f-]{36}\/[0-9a-f-]{36}\.bin$/;
const KEY = /^[A-Za-z0-9+/]{43}=$/;
const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const isSide = (value: unknown): value is number => Number.isInteger(value) && (value as number) > 0 && (value as number) <= 10_000;

export function parseWikiImage(value: unknown): WikiImage | null {
  if (!isObject(value) || !Object.keys(value).every((key) => ['path', 'key', 'alt', 'width', 'height'].includes(key))) return null;
  if (typeof value.path !== 'string' || !PATH.test(value.path) || typeof value.key !== 'string' || !KEY.test(value.key)) return null;
  if (!isSide(value.width) || !isSide(value.height)) return null;
  const image: WikiImage = { path: value.path, key: value.key, width: value.width, height: value.height };
  if (value.alt !== undefined) {
    if (typeof value.alt !== 'string' || value.alt.length > WIKI_IMAGE_LIMITS.alt) return null;
    if (value.alt.trim()) image.alt = value.alt;
  }
  return image;
}

/** Scales an image to at most 1600 px on its long side, as WebP */
async function toWebp(file: Blob): Promise<{ blob: Blob; width: number; height: number }> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, WIKI_IMAGE_LIMITS.edge / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('canvas unavailable');
  context.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/webp', 0.85));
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

/** DM roles: encrypts and uploads an image; the result goes into the entry or a fragment */
export async function uploadWikiImage(campaignId: string, file: Blob): Promise<WikiImage> {
  const { blob, width, height } = await toWebp(file);
  if (blob.size > WIKI_IMAGE_LIMITS.bytes) throw new WikiImageError(413, 'image too large');
  const key = generateRawAesKey();
  const encrypted = await encryptPortrait(new Uint8Array(await blob.arrayBuffer()), key);
  const form = new FormData();
  form.append('bucket', BUCKET);
  form.append('campaignId', campaignId);
  form.append('file', new File([encrypted.slice().buffer], 'image.bin', { type: 'application/octet-stream' }));
  const response = await fetch('/api/assets/upload', { method: 'POST', body: form });
  const body = (await response.json().catch(() => ({}))) as { path?: string; error?: string };
  if (!response.ok || !body.path) throw new WikiImageError(response.status, body.error ?? response.statusText);
  return { path: body.path, key: bytesToBase64(key), width, height };
}

export async function deleteWikiImage(path: string): Promise<void> {
  await fetch(`/api/assets/${BUCKET}/${path}`, { method: 'DELETE' }).catch(() => undefined);
}

const cache = new Map<string, Promise<string | null>>();

/** Downloads and decrypts an image once per page; an object URL or null */
export function loadWikiImageUrl(image: Pick<WikiImage, 'path' | 'key'>): Promise<string | null> {
  const cached = cache.get(image.path);
  if (cached) return cached;
  const loading = (async () => {
    try {
      const response = await fetch(`/api/assets/${BUCKET}/${image.path}`);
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
