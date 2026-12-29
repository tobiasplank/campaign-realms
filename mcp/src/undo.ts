/**
 * What `character_update` wrote, so `character_undo` can take it back (plan
 * 20261221_plan_next_stage/04, section 11, FB-16). Every part is noted
 * before it is written: after a cancelled or failed call nobody knows
 * whether the last request arrived, so undoing compares with what is
 * stored. Lives in the session's memory only and goes with the sign-out.
 */
import type { InventoryChange } from '../../src/lib/campaign/inventory';
import { playPatch } from '../../src/lib/play/requests';
import type { CharacterPlayState } from '../../src/lib/play/state';
import type { WaitingProposal } from './waitingProposal';
import { isObject, recordOf } from '../../src/lib/validate';

export interface UndoRecord {
  /** Public id of the campaign */
  campaign: string;
  characterId: string;
  /** Resolves when the call has stopped writing, also after it was cancelled */
  settled: Promise<void>;
  /** Revision the sent proposal has when it was stored, and the one that waited before it */
  proposal?: { revision: number; former: WaitingProposal | null };
  /** `done`: the server confirmed it, so a later award is told apart from a write that never arrived */
  xp?: { from: number; to: number; done: boolean };
  inventory?: { id: string; coins: InventoryChange['coins']; items: InventoryChange['items'] };
  play?: { before: CharacterPlayState; after: CharacterPlayState };
}

/** True once a part was sent, whether or not it arrived */
export const touched = (record: UndoRecord): boolean => Boolean(record.proposal || record.xp || record.inventory || record.play);

const CHANGES_MAX = 10;

/** The last changes per character, newest last */
export class UndoLog {
  private readonly records = new Map<string, UndoRecord[]>();

  add(record: UndoRecord): void {
    this.records.set(record.characterId, [...(this.records.get(record.characterId) ?? []), record].slice(-CHANGES_MAX));
  }

  last(campaign: string, characterId: string): UndoRecord | null {
    return this.records.get(characterId)?.filter((record) => record.campaign === campaign).at(-1) ?? null;
  }

  drop(record: UndoRecord): void {
    this.records.set(record.characterId, (this.records.get(record.characterId) ?? []).filter((entry) => entry !== record));
  }

  clear(): void {
    this.records.clear();
  }
}

/** The Experience Points the character has without the change; null when it never arrived */
export function xpWithout(change: NonNullable<UndoRecord['xp']>, now: number): number | null {
  if (now === change.to) return change.from;
  // Something was awarded since: only this change goes, never what came after it
  return change.done ? Math.max(0, now - (change.to - change.from)) : null;
}

/** The entry that takes an inventory change back */
export const counterEntry = ({ coins, items }: NonNullable<UndoRecord['inventory']>): Pick<InventoryChange, 'coins' | 'items'> => ({
  coins: Object.fromEntries(Object.entries(coins).map(([coin, amount]) => [coin, -amount])),
  items: items.map((item) => ({ ...item, quantity: -item.quantity })),
});

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const entryOf = (state: CharacterPlayState, key: string, entry: string): unknown => {
  const map = recordOf(state)[key];
  return isObject(map) ? map[entry] : undefined;
};

/**
 * The patch back to the values from before; null when one of them changed
 * since. The player's device may not have taken the change over yet, so
 * the former values are fine too: it applies both requests in order.
 */
export function playBack({ before, after }: NonNullable<UndoRecord['play']>, now: CharacterPlayState): ReturnType<typeof playPatch> | null {
  const back = playPatch(after, before);
  const [current, written, former] = [recordOf(now), recordOf(after), recordOf(before)];
  const untouched =
    // Which sheet the damage was counted on is no value of its own
    Object.keys(back.patch).every((key) => key === 'trackers' || same(current[key], written[key]) || same(current[key], former[key])) &&
    Object.entries(back.merge).every(([key, entries]) =>
      Object.keys(entries).every((entry) => {
        const value = entryOf(now, key, entry);
        return same(value, entryOf(after, key, entry)) || same(value, entryOf(before, key, entry));
      }),
    );
  return untouched ? back : null;
}
