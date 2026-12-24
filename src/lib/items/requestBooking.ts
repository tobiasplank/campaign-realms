/**
 * Answering a player's request for an item (plan
 * 20261221_plan_next_stage/06_text_items.md, phase 6). The ledger is read
 * right before: a request that was withdrawn or answered meanwhile, a text
 * item that is gone and coins that are spent are told before anything is
 * written. The database then closes the request and stores the answer in
 * one step. Afterwards the ledger is read again, because an answer counts
 * only as a whole.
 */
import type { Identity } from '../crypto/identity';
import type { CampaignKeys } from '../campaign/keys';
import { countingId, holdingsCover, type InventoryChange } from '../campaign/inventory';
import { decideItemRequest, fetchInventory, holdingsOf, InventoryError, openInventory, type ChangeDraft, type OpenedEntry } from '../campaign/inventoryStore';
import { freeCoins, openItemRequests, type ItemRequest } from '../campaign/itemRequests';
import { activeStages, defaultStage } from './conditions';
import { blockedBy, holderState, type TextBoardInput } from './textBoard';

type BookingState = Omit<TextBoardInput, 'notes' | 'entries'>;

/** `answered`: withdrawn or decided meanwhile; `coins`: not enough left; `gone`, `offered`: the text item it replaces; `uncounted`: stored, but something was missing at that moment */
export type AnswerProblem = 'answered' | 'coins' | 'gone' | 'offered' | 'uncounted';

/** Why the answer can't be written now; null when it can */
export function answerProblem(state: BookingState, entries: readonly OpenedEntry[], request: ItemRequest, draft: ChangeDraft): Exclude<AnswerProblem, 'uncounted'> | null {
  if (!openItemRequests(entries).some((open) => open.id === request.id)) return 'answered';
  const blocked = blockedBy({ ...state, entries }, draft);
  if (blocked) return blocked;
  const { book, conditions } = state;
  const holdings = holdingsOf(entries, request.characterId, book, state.equipment.get(request.characterId), conditions);
  const free = { ...holdings, coins: freeCoins(holdings.coins, entries, request.characterId) };
  return holdingsCover(free, { v: 2, ...draft } as InventoryChange, defaultStage(activeStages(conditions))?.id ?? null) ? null : 'coins';
}

/** Resolves with why nothing was given, or null */
export async function answerRequest(campaignId: string, keys: CampaignKeys, identity: Identity, state: BookingState, request: ItemRequest, draft: ChangeDraft): Promise<AnswerProblem | null> {
  const load = async () => {
    const response = await fetchInventory(campaignId, [request.characterId]);
    return { response, entries: (await openInventory(campaignId, response, { kind: 'dm', keys })).entries };
  };
  const before = await load();
  const problem = answerProblem(state, before.entries, request, draft);
  if (problem) return problem;
  try {
    await decideItemRequest(campaignId, keys, identity, before.response, request.distributionId, draft);
  } catch (err) {
    // Another DM role, or the player, was faster
    if (err instanceof InventoryError && err.status === 404) return 'answered';
    throw err;
  }
  const { entries } = await load();
  return holderState({ ...state, entries }, request.characterId).skipped.has(countingId(draft)) ? 'uncounted' : null;
}
