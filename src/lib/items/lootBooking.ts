/**
 * Books what a confirmed loot distribution came from (audit fix plan WP-14,
 * F-A9b-5): quest reward parts become paid, a plundered shop is emptied. The
 * quest and shop pages only open the wizard; nothing changes while it is
 * open or when it is cancelled.
 */
import type { CampaignKeys } from '../campaign/keys';
import type { CampaignCharacterRecord } from '../characters/wire';
import type { Identity } from '../crypto/identity';
import { bookQuestParts } from '../quests';
import { plunderFromShop } from '../shops';
import { plunderPapers, type PlunderedPapers } from '../shops/plunderPapers';
import { ItemsKeptError, type LootBooking } from './lootPrefill';

/** Where a paper of a plundered shop goes: `c:<character>` or `p:<party>` for its chest */
export interface PaperTo {
  id: string;
  to: string;
}

/**
 * Papers leave the shop only after it was emptied: when that fails, none of
 * them moved. Returns what became of them. Items of a quest leave only after
 * it has ended, so nobody loses anything for a quest that still runs
 * (`ItemsKeptError` when they stayed).
 */
export async function bookLoot(campaignId: string, booking: LootBooking, papers: readonly PaperTo[], keys: CampaignKeys, identity: Identity, records: readonly CampaignCharacterRecord[]): Promise<PlunderedPapers | null> {
  if (booking.kind === 'quest') {
    await bookQuestParts(campaignId, booking.questId, booking.parts, { status: booking.status, endNote: booking.endNote }, keys, identity);
    if (booking.handOver) {
      try {
        const { handOverItems } = await import('../quests/questHoldings');
        await handOverItems({ campaignId, identity, isDm: true, records }, booking.handOver);
      } catch (err) {
        console.error('[quests] Handing the items over failed:', err);
        throw new ItemsKeptError('items-kept');
      }
    }
    return null;
  }
  if (!booking.papersOnly) await plunderFromShop(campaignId, booking.shopId, keys, identity);
  return papers.length > 0 ? plunderPapers(campaignId, booking.shopId, papers, keys, identity) : null;
}
