/**
 * Books what a confirmed loot distribution came from (audit fix plan WP-14,
 * F-A9b-5): quest reward parts become paid, a plundered shop is emptied. The
 * quest and shop pages only open the wizard; nothing changes while it is
 * open or when it is cancelled.
 */
import type { CampaignKeys } from '../campaign/keys';
import type { Identity } from '../crypto/identity';
import { bookQuestParts } from '../quests';
import { plunderFromShop } from '../shops';
import type { LootBooking } from './lootPrefill';

export async function bookLoot(campaignId: string, booking: LootBooking, keys: CampaignKeys, identity: Identity): Promise<void> {
  if (booking.kind === 'quest') await bookQuestParts(campaignId, booking.questId, booking.parts, { status: booking.status, endNote: booking.endNote }, keys, identity);
  else if (!booking.papersOnly) await plunderFromShop(campaignId, booking.shopId, keys, identity);
}
