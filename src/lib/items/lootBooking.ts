/**
 * Books what a confirmed loot distribution came from (audit fix plan WP-14,
 * F-A9b-5): quest reward parts become paid, a plundered shop is emptied. The
 * quest and shop pages only open the wizard; nothing changes while it is
 * open or when it is cancelled.
 */
import type { CampaignKeys } from '../campaign/keys';
import type { CampaignCharacterRecord } from '../characters/wire';
import type { Identity } from '../crypto/identity';
import { bookQuestParts, claimQuestParts } from '../quests/runs';
import { claimPlunder, plunderFromShop } from '../shops';
import { plunderPapers, type PlunderedPapers } from '../shops/plunderPapers';
import type { HandedOver } from '../quests/questItems';
import { ItemsKeptError, type LootBooking, type LootPrefill } from './lootPrefill';

/** Where a paper of a plundered shop goes: `c:<character>` or `p:<party>` for its chest */
export interface PaperTo {
  id: string;
  to: string;
}

/**
 * Before anything is given: whether this distribution (`claim`) is the one
 * that hands it out, see `claimQuestParts` and `claimPlunder`. Papers of a
 * shop need no claim, each leaves in the step that gives it.
 */
export async function claimLoot(campaignId: string, booking: LootBooking, offered: Pick<LootPrefill, 'items' | 'coins'>, claim: string, force: boolean, keys: CampaignKeys, identity: Identity): ReturnType<typeof claimQuestParts> {
  if (booking.kind === 'quest') return claimQuestParts(campaignId, booking.questId, booking.parts, claim, force, keys, identity);
  return booking.papersOnly ? 'claimed' : claimPlunder(campaignId, booking.shopId, { items: offered.items ?? [], coins: offered.coins ?? {} }, claim, force, keys, identity);
}

export interface LootBooked {
  papers: PlunderedPapers | null;
  /** What left the inventories for the quest, and what was missing */
  items: HandedOver[];
  /** Somebody else had ended the quest already, so its items were not taken a second time */
  late: boolean;
}

/**
 * Papers leave the shop only after it was emptied: when that fails, none of
 * them moved. Returns what became of them. Items of a quest leave only after
 * it has ended, so nobody loses anything for a quest that still runs
 * (`ItemsKeptError` when they stayed).
 */
export async function bookLoot(campaignId: string, booking: LootBooking, papers: readonly PaperTo[], keys: CampaignKeys, identity: Identity, records: readonly CampaignCharacterRecord[]): Promise<LootBooked> {
  if (booking.kind === 'quest') {
    const { ended, contractors } = await bookQuestParts(campaignId, booking.questId, booking.parts, { status: booking.status, endNote: booking.endNote }, keys, identity);
    if (booking.handOver && ended) {
      try {
        const { handOverItems } = await import('../quests/questHoldings');
        return { papers: null, items: await handOverItems({ campaignId, identity, isDm: true, records }, booking.handOver, contractors), late: false };
      } catch (err) {
        console.error('[quests] Handing the items over failed:', err);
        throw new ItemsKeptError('items-kept');
      }
    }
    return { papers: null, items: [], late: booking.handOver !== undefined && !ended };
  }
  if (!booking.papersOnly) await plunderFromShop(campaignId, booking.shopId, keys, identity);
  return { papers: papers.length > 0 ? await plunderPapers(campaignId, booking.shopId, papers, keys, identity) : null, items: [], late: false };
}
