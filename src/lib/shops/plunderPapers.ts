/**
 * Papers of a plundered shop on their way to chests and characters (plan
 * 20261221_plan_next_stage/07). Apart from index.ts, so that pages which only
 * read shops don't carry it.
 */
import type { CampaignKeys } from '../campaign/keys';
import { ContentRequestError } from '../campaignContent/client';
import type { Identity } from '../crypto/identity';
import { uuidV7 } from '../crypto/campaignContent';
import { judgeShelf, loadPaperStore, paperBytes, targetOf, type PaperTarget } from '../documents/shopPapers';
import { updateShop } from './index';
import { moving } from './paperSale';
import { MAX_MOVED_PAPERS } from './rowsWire';
import { addPlundered, shelfPapers, withoutDocuments, withoutPapers, type PlunderRecord } from './shop';

/** Texts and keys in one request, about; the server takes 3.6 MB with the rows of the shop */
const PLUNDER_BYTES = 2_000_000;

export interface PlunderedPapers {
  /** Papers that arrived, by their id on the shelf */
  given: string[];
  /** Papers that were not there any more: sold or given away meanwhile */
  gone: string[];
  /** Papers still on the shelf: their receiver has no key yet, they can't be read, or the connection broke */
  left: string[];
}

/**
 * DM roles: hands papers of a plundered shop to characters (`c:`) and chests
 * (`p:`). A paper leaves the shelf in the step in which it arrives, as many in
 * one step as fit; whatever breaks off, each paper is on the shelf or with its
 * receiver. When the distribution is taken back later, papers stay where they
 * are, as goods do.
 */
export async function plunderPapers(campaignId: string, shopId: string, targets: readonly { id: string; to: string }[], keys: CampaignKeys, identity: Identity): Promise<PlunderedPapers> {
  const result: PlunderedPapers = { given: [], gone: [], left: [] };
  const recordId = uuidV7();
  const at = new Date().toISOString();
  let open = [...targets];
  while (open.length > 0) {
    let step: PlunderedPapers = { given: [], gone: [], left: [] };
    try {
      await updateShop(
        campaignId,
        shopId,
        async (shop, secret) => {
          step = { given: [], gone: [], left: [] };
          const shelf = shelfPapers(shop, secret);
          const store = await loadPaperStore(campaignId, keys, identity);
          const moved: PaperTarget[] = [];
          const papers: PlunderRecord['papers'] = [];
          let bytes = 0;
          for (const { id, to } of open) {
            const paper = shelf.find((entry) => entry.id === id);
            // The Dungeon Master hands it over: how it looked on the shelf doesn't matter
            const found = paper && judgeShelf(paper, store);
            const current = found?.state === 'changed' ? judgeShelf({ ...paper!, look: found.look }, store) : found;
            // One document on two places of the shelf goes once
            if (!current || current.state === 'gone' || (current.state === 'ready' && moved.some(({ document }) => document.id === current.document.id))) {
              step.gone.push(id);
              continue;
            }
            const target = current.state === 'ready' ? targetOf(current.document, to, store.recipients) : null;
            if (!target) {
              step.left.push(id);
              continue;
            }
            if (moved.length > 0 && (moved.length >= MAX_MOVED_PAPERS || bytes + paperBytes(target) > PLUNDER_BYTES)) break;
            bytes += paperBytes(target);
            moved.push(target);
            papers.push({ id, documentId: target.document.id, to });
            step.given.push(id);
          }
          const away = [...step.given, ...step.gone];
          const left = withoutDocuments(secret, away);
          return {
            shop: withoutPapers(shop, away),
            secret: papers.length > 0 ? addPlundered(left, { id: recordId, at, papers }) : left,
            ...(moved.length > 0 ? { papers: moving(campaignId, moved, identity) } : {}),
          };
        },
        keys,
        identity,
      );
    } catch (err) {
      console.error('[shops] Handing out the papers of a shop failed:', err instanceof ContentRequestError ? err.status : 'unknown');
      step = { given: [], gone: [], left: open.map(({ id }) => id) };
    }
    const seen = new Set([...step.given, ...step.gone, ...step.left]);
    // The shop is gone
    if (seen.size === 0) step.left = open.map(({ id }) => id);
    result.given.push(...step.given);
    result.gone.push(...step.gone);
    result.left.push(...step.left);
    open = seen.size === 0 ? [] : open.filter(({ id }) => !seen.has(id));
  }
  return result;
}
