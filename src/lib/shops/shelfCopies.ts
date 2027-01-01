/**
 * Storing and reading what customers may read before buying (shelfCopy.ts).
 * Dungeon Masters' pages store a missing copy through `reconcileShelfCopies`;
 * the server removes one in the step in which its document or the readers of
 * its shop change, and refuses it from a page that is out of date
 * (`public.save_shop_paper`). Loaded only for shops with papers.
 */
import { pictureBlob } from '../images/pictureBlob';
import { fetchWire } from '../api/client';
import { campaignChanged } from '../api/shared';
import { looseObject } from '../api/wire';
import type { CampaignKeys } from '../campaign/keys';
import { ContentRequestError, deleteCampaignContent, fetchContentOutline, openCampaignContent, requestContentOutline, requestContentRow, sealCampaignContent, sealedStored, type ContentOutline } from '../campaignContent/client';
import { saveWithRetry } from '../campaignContent/library';
import { loadPortrait, loadPortraitUrl } from '../characters/portrait';
import { mayUse } from '../crypto/formerMembers';
import type { Identity } from '../crypto/identity';
import { base64ToBytes, bytesToBase64 } from '../crypto/encoding';
import { documentRows } from '../documents';
import { isUnheld, judgeShelf, loadPaperStore, type PaperStore, type ShelfState } from '../documents/shopPapers';
import { compressImageToWebP } from '../images/compressor';
import { audiencePlan } from '../wiki/store';
import { loadShops, shopUsable, updateShop, type OpenShop } from './index';
import { renewPaper } from './paperSale';
import type { ShopPaperCopyBody } from './rowsWire';
import { shelfPapers, type ShelfPaper } from './shop';
import { PICTURE_BYTES_MAX, pictureIdOf, shelfCopyOf, type ShelfCopyText } from './shelfCopy';
import { SHELF_COPY_CONTENT } from './shelfCopyKinds';

/** A paper as somebody reads it who doesn't have it */
export interface ShelfReading extends Pick<ShelfCopyText, 'outside' | 'inside'> {
  id: string;
  picture: { url: string; ink: boolean } | null;
}

type Ready = Extract<ShelfState, { state: 'ready' }>['document'];

// ---------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------

async function openCopy(campaignId: string, rowId: string, keys: CampaignKeys, identity: Identity) {
  const record = await requestContentRow(campaignId, rowId);
  if (!record || record.kind !== 'shop_paper') return null;
  const opened = await openCampaignContent(SHELF_COPY_CONTENT, record, keys, identity);
  return opened.ok ? opened.value.payload : null;
}

/** What stands on a paper in a shop; null while there is nothing to read */
export async function readShelfCopy(campaignId: string, paperId: string, keys: CampaignKeys, identity: Identity): Promise<ShelfReading | null> {
  const copy = await openCopy(campaignId, paperId, keys, identity);
  if (!copy || !('inside' in copy)) return null;
  const { outside, inside, picture } = copy;
  const data = picture && (await openCopy(campaignId, picture.id, keys, identity));
  const url = data && 'data' in data ? URL.createObjectURL(pictureBlob(base64ToBytes(data.data))) : null;
  return { id: paperId, outside, inside, picture: picture && url ? { url, ink: picture.ink } : null };
}

/** DM roles read it from the document, as customers will: also in a hidden shop, which has no copy */
export async function readFromDocument(campaignId: string, paper: ShelfPaper, keys: CampaignKeys, identity: Identity): Promise<ShelfReading | null> {
  const { documents } = await loadPaperStore(campaignId, keys, identity);
  const document = documents.find((entry) => entry.id === paper.documentId);
  if (!document || !isUnheld(document) || document.inside.state !== 'open') return null;
  const { image } = document.inside.row.payload;
  const url = image ? await loadPortraitUrl(image) : null;
  const { outside, inside } = shelfCopyOf(paper.id, document.payload, document.inside.row.payload);
  return { id: paper.id, outside, inside, picture: image && url ? { url, ink: image.ink } : null };
}

// ---------------------------------------------------------------------------
// Storing (DM roles)
// ---------------------------------------------------------------------------

const SMALLER = [
  { maxWidth: 1024, maxHeight: 1024, quality: 0.7 },
  { maxWidth: 1024, maxHeight: 1024, quality: 0.5 },
  { maxWidth: 896, maxHeight: 896, quality: 0.5 },
  { maxWidth: 768, maxHeight: 768, quality: 0.5 },
  { maxWidth: 640, maxHeight: 640, quality: 0.5 },
  { maxWidth: 512, maxHeight: 512, quality: 0.4 },
] as const;

/** The document's picture, small enough for a row; an error when it can't be loaded, so no copy goes without it */
async function pictureData(image: { path: string; key: string }): Promise<string> {
  const blob = await loadPortrait(image);
  if (!blob) throw new Error('picture-not-loaded');
  let small = blob;
  for (const step of SMALLER) {
    if (small.size <= PICTURE_BYTES_MAX) break;
    const made = await compressImageToWebP(new File([blob], 'picture', { type: blob.type }), step);
    URL.revokeObjectURL(made.previewUrl);
    small = made.blob;
  }
  if (small.size > PICTURE_BYTES_MAX) throw new Error('picture-too-large');
  return bytesToBase64(new Uint8Array(await small.arrayBuffer()));
}

/** Seals and stores the copy of one paper for those who see its shop. False while the shop itself still has to reach its new readers; an out of date page stores nothing (409). */
async function storeCopy(campaignId: string, shop: OpenShop, paper: ShelfPaper, document: Ready, { recipients }: PaperStore, keys: CampaignKeys, identity: Identity): Promise<boolean> {
  const plan = shop.visibility === 'selected' ? audiencePlan(shop.payload.audience ?? 'gm', recipients, shop.record) : null;
  if (plan && (plan.stale || plan.visibility !== 'selected')) return false;
  const { row } = document.inside;
  const { image } = row.payload;
  const seal = (id: string, payload: unknown) =>
    sealCampaignContent(SHELF_COPY_CONTENT, { campaignId, kind: 'shop_paper', visibility: shop.visibility, payload, id, ...(plan ? { recipients: plan.recipients } : {}) }, keys, identity);
  const sealed = [await seal(paper.id, shelfCopyOf(paper.id, document.payload, row.payload)), ...(image ? [await seal(pictureIdOf(paper.id), { v: 1, data: await pictureData(image) })] : [])];
  const known = ({ id, revision }: { id: string; revision: number }) => ({ id, revision });
  const body: ShopPaperCopyBody = { shop: known(shop.handle), document: known(document.handle), text: known(row.handle), rows: sealed.map((save) => ({ id: save.handle.id, ...save.body })) };
  await saveWithRetry(() =>
    fetchWire(`/api/campaigns/${campaignId}/shop-papers`, { method: 'POST', body: JSON.stringify(body) }, looseObject({}), (status, message) => new ContentRequestError(status, message ?? '')),
  );
  for (const save of sealed) sealedStored(save);
  return true;
}

/** Papers this page could not give a copy: loading every document again waits a while */
const tried = new Map<string, number>();
const AGAIN_MS = 5 * 60_000;

/**
 * Copies of papers no shop has any more: a page that stored one while another
 * took the paper off the shelf leaves it behind. Judged by what the server
 * has now, and only when every shop there can be read.
 */
async function removeLeftCopies(campaignId: string, keys: CampaignKeys, identity: Identity): Promise<void> {
  const outline = await requestContentOutline(campaignId);
  campaignChanged(campaignId);
  const shops = await loadShops(campaignId, keys, identity);
  if (outline.some((row) => row.kind === 'shop' && !shops.some((shop) => shop.id === row.id))) return;
  // The server takes a picture along with its text
  for (const id of leftCopies(outline, shops)) await deleteCampaignContent(campaignId, id);
}

/** Copies that belong to no paper on a shelf; without the pictures of others that are left */
function leftCopies(outline: readonly ContentOutline[], shops: readonly OpenShop[]): string[] {
  const shelf = shops.flatMap((shop) => (shop.payload.papers ?? []).flatMap(({ id }) => [id, pictureIdOf(id)]));
  const left = outline.filter((row) => row.kind === 'shop_paper' && !shelf.includes(row.id)).map((row) => row.id);
  return left.filter((id) => !left.some((other) => pictureIdOf(other) === id));
}

/**
 * DM roles: every paper without a seal in a shop others see gets the copy
 * they read; a paper whose outside changed is shown anew, under a new id.
 * Copies nobody needs any more are removed. Documents are loaded only when a
 * copy is missing. Returns how many were stored.
 */
export async function reconcileShelfCopies(campaignId: string, keys: CampaignKeys, identity: Identity, now = Date.now()): Promise<number> {
  const outline = await fetchContentOutline(campaignId);
  if (!outline.some((row) => row.kind === 'shop')) return 0;
  const copies = new Set(outline.filter((row) => row.kind === 'shop_paper').map((row) => row.id));
  const shops = await loadShops(campaignId, keys, identity);
  if (leftCopies(outline, shops).length > 0) {
    await removeLeftCopies(campaignId, keys, identity).catch((err: unknown) => {
      // Gone already: another page of a Dungeon Master was faster
      if (!(err instanceof ContentRequestError) || err.status !== 404) console.error('[shops] Removing what customers may no longer read failed:', err instanceof ContentRequestError ? err.status : 'unknown');
    });
  }
  const missing = shops.flatMap((shop) =>
    shop.visibility === 'gm' || !shop.secret ? [] : shelfPapers(shop.payload, shop.secret.payload).flatMap((paper) => (paper.look.sealed || copies.has(paper.id) || now - (tried.get(paper.id) ?? 0) < AGAIN_MS ? [] : [{ shop, paper }])),
  );
  if (missing.length === 0) return 0;
  const store = await loadPaperStore(campaignId, keys, identity);
  let stored = 0;
  for (const { shop, paper } of missing) {
    const found = judgeShelf(paper, store);
    try {
      // A copy or a new look would sign what a former member wrote and no DM has confirmed
      if ((found.state === 'ready' && !documentRows(found.document).every((row) => !row || mayUse(row))) || (found.state === 'changed' && !shopUsable(shop))) {
        tried.set(paper.id, now);
        continue;
      }
      if (found.state === 'ready') {
        if (await storeCopy(campaignId, shop, paper, found.document, store, keys, identity)) stored++;
      } else if (found.state === 'changed') {
        await updateShop(campaignId, shop.id, (payload, secret) => (secret.papers?.[paper.id] === paper.documentId ? renewPaper(payload, secret, paper, found.look) : { shop: payload, secret }), keys, identity);
      } else tried.set(paper.id, now);
    } catch (err) {
      // Changed meanwhile: its signal starts the next run. Taken: another page of a Dungeon Master was faster.
      if (err instanceof ContentRequestError && err.status === 409) continue;
      tried.set(paper.id, now);
      console.error('[shops] Storing what customers may read failed:', err instanceof ContentRequestError ? err.status : 'unknown');
    }
  }
  return stored;
}
