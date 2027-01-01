/**
 * Loading and saving the currency book of a campaign (phase P2c; pure rules
 * in currency.ts). The book is campaign content of kind 'currencies', read
 * by every member and written by DM roles. A campaign without a book uses
 * the SRD coins.
 *
 * Own coin images (stored by coinUpload.ts) are WebP, encrypted with
 * their own key and stored in the campaign's secure bucket (charged to the
 * campaign quota); path and key live inside the encrypted book.
 */
import { pictureBlob } from '../images/pictureBlob';
import { apiFetch } from '../api/request';
import { base64ToBytes } from '../crypto/encoding';
import type { Identity } from '../crypto/identity';
import { decryptPortrait } from '../crypto/keyWrap';
import { fetchCampaignContent, openCampaignContent, saveCampaignContent, ContentRequestError, type ContentHandle } from '../campaignContent/client';
import { CURRENCY_CONTENT } from './currencyKinds';
import { mayUse } from '../crypto/formerMembers';
import { saveWithRetry } from '../campaignContent/library';
import type { CampaignKeys } from './keys';
import { defaultCurrencyBook, type CurrencyBook } from './currency';

export interface OpenCurrencyBook {
  book: CurrencyBook;
  /** null while the campaign uses the SRD coins */
  handle: ContentHandle | null;
  /**
   * The book exists but can't be read (damaged or no key yet); the SRD coins
   * stand in. Also when nobody stands for a former member's book: it is
   * shown, and nothing is booked with it.
   */
  unreadable: boolean;
}

export async function loadCurrencyBook(campaignId: string, keys: CampaignKeys, identity: Identity): Promise<OpenCurrencyBook> {
  const [record] = await fetchCampaignContent(campaignId, ['currencies']);
  if (!record) return { book: defaultCurrencyBook(), handle: null, unreadable: false };
  const opened = await openCampaignContent(CURRENCY_CONTENT, record, keys, identity);
  if (!opened.ok || opened.value.kind !== 'currencies') return { book: defaultCurrencyBook(), handle: null, unreadable: true };
  return { book: opened.value.payload, handle: opened.handle, unreadable: !mayUse(opened.handle) };
}

/** Saves the book (DM roles); on a conflict the caller reloads and decides again */
export async function saveCurrencyBook(campaignId: string, keys: CampaignKeys, identity: Identity, current: OpenCurrencyBook, book: CurrencyBook): Promise<OpenCurrencyBook> {
  if (current.unreadable) throw new ContentRequestError(409, 'book unreadable');
  const previous = current.handle;
  const handle = await saveWithRetry(() =>
    saveCampaignContent(CURRENCY_CONTENT, { campaignId, kind: 'currencies', visibility: 'party', payload: book, ...(previous ? { previous } : {}) }, keys, identity),
  );
  return { book, handle, unreadable: false };
}

export const IMAGE_BUCKET = 'campaign-assets-secure';
const MAX_IMAGE_BYTES = 256 * 1024;

const imageCache = new Map<string, Promise<string | null>>();

/** Downloads and decrypts a coin image once per page; an object URL or null */
export function loadCoinImageUrl(image: { path: string; key: string }): Promise<string | null> {
  const cached = imageCache.get(image.path);
  if (cached) return cached;
  const loading = (async () => {
    try {
      const response = await apiFetch(`/api/assets/${IMAGE_BUCKET}/${image.path}`);
      if (!response.ok) return null;
      const encrypted = new Uint8Array(await response.arrayBuffer());
      if (encrypted.length > MAX_IMAGE_BYTES + 64) return null;
      const bytes = await decryptPortrait(encrypted, base64ToBytes(image.key));
      return URL.createObjectURL(pictureBlob(bytes));
    } catch {
      return null;
    }
  })();
  imageCache.set(image.path, loading);
  return loading;
}
