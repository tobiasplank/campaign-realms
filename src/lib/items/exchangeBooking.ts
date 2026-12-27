/**
 * Books exchanges of text items and tells whether they counted (plan
 * 20261221_plan_next_stage/06_text_items.md, phase 3). An exchange counts
 * only while the holder has what goes. So the holders' ledger is read right
 * before writing, and what is gone or in an open offer is not written at
 * all; it is read again afterwards, because another DM role may have been
 * faster. The caller says what did not happen.
 */
import type { Identity } from '../crypto/identity';
import { uuidV7 } from '../crypto/campaignContent';
import { countingId, holderKey } from '../campaign/inventory';
import type { CampaignKeys } from '../campaign/keys';
import { countingChanges, fetchInventory, openInventory, recordInventoryChanges, sendOnTop, type ChangeDraft, type OpenedEntry } from '../campaign/inventoryStore';
import { blockedBy, holderState, type TextBoardInput } from './textBoard';

type BookingState = Omit<TextBoardInput, 'notes' | 'entries'>;

/** `gone`: no longer held, or someone was faster; `offered`: in an open offer */
export interface MissedChange {
  draft: ChangeDraft;
  why: 'gone' | 'offered';
}

/** What can be written now, what can't, and what an earlier try wrote already */
export function sortDrafts(state: BookingState, entries: readonly OpenedEntry[], drafts: readonly ChangeDraft[]): { write: ChangeDraft[]; missed: MissedChange[] } {
  // Only what counts is written: a member's entry with the same id is not
  const written = (draft: ChangeDraft) => countingChanges(entries, holderKey(draft), state.book, state.conditions).some((change) => countingId(change) === countingId(draft));
  const write: ChangeDraft[] = [];
  const missed: MissedChange[] = [];
  for (const draft of drafts) {
    // A lost answer: the entry stands and counts, nothing is written twice
    if (written(draft) && !holderState({ ...state, entries }, holderKey(draft)).skipped.has(countingId(draft))) continue;
    const why = blockedBy({ ...state, entries }, draft);
    if (why) missed.push({ draft, why });
    else write.push(draft);
  }
  return { write, missed };
}

/** Resolves with the drafts that did not count */
export async function bookExchanges(campaignId: string, keys: CampaignKeys, identity: Identity, state: BookingState, drafts: readonly ChangeDraft[]): Promise<MissedChange[]> {
  const characters = drafts.flatMap((draft) => ('characterId' in draft && draft.characterId ? [draft.characterId] : []));
  const parties = drafts.flatMap((draft) => ('partyId' in draft && draft.partyId ? [draft.partyId] : []));
  const load = async () => {
    const response = await fetchInventory(campaignId, characters, parties);
    return { response, entries: (await openInventory(campaignId, response, { kind: 'dm', keys })).entries };
  };
  let missed: MissedChange[] = [];
  let write: ChangeDraft[] = [];
  // Null when nothing is left to write
  const check = async () => {
    const { response, entries } = await load();
    ({ write, missed } = sortDrafts(state, entries, drafts));
    return write.length > 0 ? response : null;
  };
  const before = await check();
  if (!before) return missed;
  // A party storage that changed in between is read and checked once more
  if (!(await sendOnTop(before, (response) => recordInventoryChanges(campaignId, keys, identity, response, write, uuidV7()), check))) return missed;
  const { entries } = await load();
  return [...missed, ...write.filter((draft) => holderState({ ...state, entries }, holderKey(draft)).skipped.has(countingId(draft))).map((draft) => ({ draft, why: 'gone' as const }))];
}

/**
 * Exchanges, and only then opens a hidden item to the players: when nothing
 * was exchanged, it stays secret. `opened` is false when the exchange
 * counted but the players can't see the item yet.
 */
export async function exchangeThenOpen(drafts: readonly ChangeDraft[], book: () => Promise<MissedChange[]>, open: (() => Promise<unknown>) | null): Promise<{ missed: MissedChange[]; opened: boolean }> {
  const missed = await book();
  if (!open || missed.length >= drafts.length) return { missed, opened: true };
  try {
    await open();
    return { missed, opened: true };
  } catch (err) {
    console.error('[text items] Opening the item to the players failed:', err);
    return { missed, opened: false };
  }
}
