/**
 * Books exchanges of text items and tells whether they counted (plan
 * 20261221_plan_next_stage/06_text_items.md, phase 3). An exchange counts
 * only while the holder has what goes, so after writing, the holders' ledger
 * is read again: when another DM role was faster, or the item was given
 * away meanwhile, nothing changed and the caller says so.
 */
import type { Identity } from '../crypto/identity';
import { uuidV7 } from '../crypto/campaignContent';
import { inventoryHolder } from '../crypto/inventory';
import type { CampaignKeys } from '../campaign/keys';
import { fetchInventory, openInventory, recordInventoryChanges, type ChangeDraft } from '../campaign/inventoryStore';
import { holderState, type TextBoardInput } from './textBoard';

/** Resolves with the drafts that did not count */
export async function bookExchanges(campaignId: string, keys: CampaignKeys, identity: Identity, state: Omit<TextBoardInput, 'notes' | 'entries'>, drafts: readonly ChangeDraft[]): Promise<ChangeDraft[]> {
  const characters = drafts.flatMap((draft) => ('characterId' in draft && draft.characterId ? [draft.characterId] : []));
  const parties = drafts.flatMap((draft) => ('partyId' in draft && draft.partyId ? [draft.partyId] : []));
  const recipients = await fetchInventory(campaignId, characters, parties);
  await recordInventoryChanges(campaignId, keys, identity, recipients, drafts, uuidV7());
  const { entries } = await openInventory(campaignId, await fetchInventory(campaignId, characters, parties), { kind: 'dm', keys });
  return drafts.filter((draft) => holderState({ ...state, entries }, inventoryHolder(draft.partyId ? { partyId: draft.partyId } : { characterId: draft.characterId ?? '' })).skipped.has(draft.id));
}
