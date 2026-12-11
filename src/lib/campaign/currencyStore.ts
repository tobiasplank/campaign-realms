/**
 * Loading and saving the currency book of a campaign (phase P2c; pure rules
 * in currency.ts). The book is campaign content of kind 'currencies', read
 * by every member and written by DM roles. A campaign without a book uses
 * the SRD coins.
 *
 * Own coin images are compressed to WebP in the browser, encrypted with
 * their own key and stored in the campaign's secure bucket (charged to the
 * campaign quota); path and key live inside the encrypted book.
 */
import { generateRawAesKey } from '../crypto/aes';
import { base64ToBytes, bytesToBase64 } from '../crypto/encoding';
import type { Identity } from '../crypto/identity';
import { decryptPortrait, encryptPortrait } from '../crypto/keyWrap';
import { fetchCampaignContent, openCampaignContent, saveCampaignContent, ContentRequestError, type ContentHandle } from '../campaignContent/client';
import { saveWithRetry } from '../campaignContent/library';
import type { CampaignKeys } from './keys';
import { defaultCurrencyBook, type CurrencyBook } from './currency';

export interface OpenCurrencyBook {
  book: CurrencyBook;
  /** null while the campaign uses the SRD coins */
  handle: ContentHandle | null;
  /** The book exists but can't be read (damaged or no key yet); the SRD coins stand in */
  unreadable: boolean;
}

export async function loadCurrencyBook(campaignId: string, keys: CampaignKeys, identity: Identity): Promise<OpenCurrencyBook> {
  const [record] = await fetchCampaignContent(campaignId, ['currencies']);
  if (!record) return { book: defaultCurrencyBook(), handle: null, unreadable: false };
  const opened = await openCampaignContent(record, keys, identity);
  if (!opened.ok || opened.value.kind !== 'currencies') return { book: defaultCurrencyBook(), handle: null, unreadable: true };
  return { book: opened.value.payload, handle: opened.handle, unreadable: false };
}

/** Saves the book (DM roles); on a conflict the caller reloads and decides again */
export async function saveCurrencyBook(campaignId: string, keys: CampaignKeys, identity: Identity, current: OpenCurrencyBook, book: CurrencyBook): Promise<OpenCurrencyBook> {
  if (current.unreadable) throw new ContentRequestError(409, 'book unreadable');
  const previous = current.handle;
  const handle = await saveWithRetry(() =>
    saveCampaignContent({ campaignId, kind: 'currencies', visibility: 'party', payload: book, ...(previous ? { previous } : {}) }, keys, identity),
  );
  return { book, handle, unreadable: false };
}

const IMAGE_BUCKET = 'campaign-assets-secure';
const MAX_IMAGE_BYTES = 256 * 1024;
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
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/webp', 0.85));
  if (!blob) throw new Error('encoding failed');
  return blob;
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
  const response = await fetch('/api/assets/upload', { method: 'POST', body: form });
  const body = (await response.json().catch(() => ({}))) as { path?: string; error?: string };
  if (!response.ok || !body.path) throw new CoinImageError(response.status, body.error ?? response.statusText);
  return { path: body.path, key: bytesToBase64(key) };
}

export async function deleteCoinImage(path: string): Promise<void> {
  await fetch(`/api/assets/${IMAGE_BUCKET}/${path}`, { method: 'DELETE' }).catch(() => undefined);
}

const imageCache = new Map<string, Promise<string | null>>();

/** Downloads and decrypts a coin image once per page; an object URL or null */
export function loadCoinImageUrl(image: { path: string; key: string }): Promise<string | null> {
  const cached = imageCache.get(image.path);
  if (cached) return cached;
  const loading = (async () => {
    try {
      const response = await fetch(`/api/assets/${IMAGE_BUCKET}/${image.path}`);
      if (!response.ok) return null;
      const encrypted = new Uint8Array(await response.arrayBuffer());
      if (encrypted.length > MAX_IMAGE_BYTES + 64) return null;
      const bytes = await decryptPortrait(encrypted, base64ToBytes(image.key));
      return URL.createObjectURL(new Blob([bytes.slice().buffer], { type: 'image/webp' }));
    } catch {
      return null;
    }
  })();
  imageCache.set(image.path, loading);
  return loading;
}
