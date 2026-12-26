/**
 * Handing out the loot of an ended fight, which counts once whoever does it
 * and from whichever device (plan 20261221_plan_next_stage/02_interface_polish.md,
 * phase 3). Only the distribution page needs it.
 */
import type { CampaignKeys } from './keys';
import type { Identity } from '../crypto/identity';
import type { LootFight } from '../items/lootPrefill';
import { InventoryError, postInventory, sealDraft, type ChangeDraft, type Recipients } from './inventoryStore';
import { LOOT_DISTRIBUTED } from './inventoryWire';

/** A distribution on its way: its id and what it hands out, as text */
export interface Sending {
  id: string;
  plan: string;
}

/**
 * The same plan goes out again under its id, so an answer that got lost never
 * hands the loot out twice; a changed plan is another distribution.
 */
export const sendingOf = (last: Sending | null, plan: string, newId: () => string): Sending => (last?.plan === plan ? last : { id: newId(), plan });

/** The loot of the fight was handed out after the page that names `known` had read it */
export const isLootDistributed = (err: unknown): boolean => err instanceof InventoryError && err.code === LOOT_DISTRIBUTED;

/**
 * DM roles: hands out the loot of an ended fight, which counts once: refused
 * when someone else handed it out since `known` (`isLootDistributed`), and
 * the same distribution sent again changes nothing. Without drafts it only
 * notes that the fight's Experience Points were given.
 */
export async function recordFightLoot(
  campaignId: string,
  keys: CampaignKeys,
  identity: Identity,
  recipients: Recipients,
  fight: LootFight,
  drafts: readonly ChangeDraft[],
  distributionId: string,
): Promise<void> {
  if (!keys.dmKeypair) throw new InventoryError(409, 'dm-key-missing');
  const entries = await Promise.all(drafts.map((draft) => sealDraft(campaignId, keys, identity, recipients, draft)));
  await postInventory(campaignId, { loot: { encounterId: fight.id, known: fight.known, distributionId, entries } });
}
