/**
 * Papers of a shop that change hands with an order, its undo or a plundering
 * (plan 20261221_plan_next_stage/07): whether they can, and their rows for the
 * step in which the shop is stored. index.ts loads it only for papers.
 */
import type { CampaignKeys } from '../campaign/keys';
import type { PaperLook } from '../campaign/paperLook';
import { uuidV7 } from '../crypto/campaignContent';
import type { Identity } from '../crypto/identity';
import { closeWax, judgeShelf, loadPaperStore, returnOf, sealPaper, seenAnew, shelfLook, targetOf, type PaperStore, type PaperTarget, type SealedPaper } from '../documents/shopPapers';
import { shelfPapers, shelve, withoutDocuments, withoutPapers, type DeclineReason, type ShopEvent, type ShelfPaper, type ShopPayload, type ShopSecretPayload } from './shop';

export { loadPaperStore };

/** Seals papers for their new holders; the wax first, right before they are stored */
export const moving =
  (campaignId: string, targets: readonly PaperTarget[], identity: Identity): ((using: CampaignKeys) => Promise<SealedPaper[]>) =>
  async (using) => {
    const sealed = await Promise.all(targets.map((target) => sealPaper(campaignId, target, using, identity)));
    await closeWax(campaignId, targets);
    return sealed;
  };

/** The shop with a paper as it looks now, under a new id and in its old place */
export function renewPaper(shop: ShopPayload, secret: ShopSecretPayload, paper: ShelfPaper, look: PaperLook): { shop: ShopPayload; secret: ShopSecretPayload } {
  const { documentId, ...shown } = seenAnew(paper, look);
  return {
    shop: { ...shop, papers: (shop.papers ?? []).map((entry) => (entry.id === paper.id ? shown : entry)) },
    secret: { ...secret, papers: { ...withoutDocuments(secret, [paper.id]).papers, [shown.id]: documentId } },
  };
}

/** What a look at the ordered papers brought: whoever sells them, why not, and the shelf as it should be then */
export type PaperSale = { state: 'ready'; targets: PaperTarget[] } | { state: 'waiting' } | { state: 'refused'; reason: DeclineReason; shop: ShopPayload; secret: ShopSecretPayload };

/** Whether the ordered papers can go to their customer. The documents are read anew each time: somebody may have given one away. */
export async function sellPapers(ids: readonly string[], characterId: string, shop: ShopPayload, secret: ShopSecretPayload, store: () => Promise<PaperStore>): Promise<PaperSale> {
  const papers = shelfPapers(shop, secret).filter((paper) => ids.includes(paper.id));
  const without = (gone: readonly string[]) => ({ shop: withoutPapers(shop, gone), secret: withoutDocuments(secret, gone) });
  // Without a document behind it a paper can never be sold
  if (papers.length < ids.length) return { state: 'refused', reason: 'paper-gone', ...without(ids.filter((id) => !papers.some((paper) => paper.id === id))) };
  const known = await store();
  const targets: PaperTarget[] = [];
  for (const paper of papers) {
    const found = judgeShelf(paper, known);
    if (found.state === 'waiting') return { state: 'waiting' };
    if (found.state === 'gone') return { state: 'refused', reason: 'paper-gone', ...without([paper.id]) };
    if (found.state === 'changed') {
      return { state: 'refused', reason: 'paper-changed', ...renewPaper(shop, secret, paper, found.look) };
    }
    const target = targetOf(found.document, `c:${characterId}`, known.recipients);
    if (!target) return { state: 'waiting' };
    targets.push(target);
  }
  return { state: 'ready', targets };
}

/** The papers of a trade on their way back; null when one of them is not with the character alone any more */
export function returningPapers(event: ShopEvent, store: PaperStore): PaperTarget[] | null {
  const targets = (event.papers ?? []).flatMap((paper) => (paper.documentId ? (returnOf(paper.documentId, event.characterId, store) ?? []) : []));
  return targets.length === (event.papers ?? []).length ? targets : null;
}

/** The shelf with returned papers, under new ids: whoever ordered one before it was sold hasn't seen how it looks now */
export function backOnShelf(shelf: { shop: ShopPayload; secret: ShopSecretPayload }, event: ShopEvent, returning: readonly PaperTarget[]): { shop: ShopPayload; secret: ShopSecretPayload } {
  let next = shelf;
  for (const { document } of returning) next = shelve(next.shop, next.secret, { id: uuidV7(), look: shelfLook(document), price: event.papers?.find((paper) => paper.documentId === document.id)?.base ?? 0, documentId: document.id }) ?? next;
  return next;
}
