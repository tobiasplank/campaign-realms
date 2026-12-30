/**
 * Ammunition of a character at the table (sheet, Actions tab): what a shot
 * takes from the inventory and how the count reads. Shooting without any left
 * stays possible, then nothing is taken.
 */
import { applyInventoryChanges, countingId, type CountedChange, type InventoryChange } from '../campaign/inventory';
import { defaultConditionOf, type CarriedSource } from '../items/carried';
import type { InventoryEntry } from '../rules/srd521/types';

/** From here on the count says that it runs out */
const LOW = 3;

export type AmmoLevel = 'none' | 'low' | 'enough';

export const ammoLevel = (count: number): AmmoLevel => (count <= 0 ? 'none' : count <= LOW ? 'low' : 'enough');

export const ammoCount = (carried: readonly InventoryEntry[], ref: string): number => carried.reduce((sum, line) => (line.item === ref ? sum + line.quantity : sum), 0);

/**
 * The line the next shot takes from, when `shots` more were fired than the
 * lines say already; null when there is none left. With item conditions the
 * pieces lie in several lines.
 */
export function shotLine(carried: readonly InventoryEntry[], ref: string, shots = 0): InventoryEntry | null {
  let before = shots;
  for (const line of carried) {
    if (line.item !== ref) continue;
    if (line.quantity > before) return line;
    before -= line.quantity;
  }
  return null;
}

/** Without changes that did not count: a shot with nothing left took nothing, so there is nothing to look for */
export function changesInForce(equipment: Parameters<typeof applyInventoryChanges>[0], { changes, book, conditions }: CarriedSource): CountedChange[] {
  const skipped = new Set<string>();
  applyInventoryChanges(equipment, changes, book, defaultConditionOf(conditions), skipped);
  return changes.filter((change) => !skipped.has(countingId(change)));
}

/** Shots older than this are of another day at the table: nobody goes back for them */
const SEARCH_MS = 12 * 60 * 60 * 1000;

/** When a change was made: its id begins with the time (UUID version 7) */
const madeAt = (id: string): number => parseInt(id.replace('-', '').slice(0, 12), 16);

export interface SpentAmmo {
  shots: number;
  /** Half of them, rounded down (SRD, Ammunition) */
  found: number;
  /** The last shot, so that leaving them is remembered until the next one */
  last: string;
}

/**
 * What the character shot of one ammunition and has not searched for yet;
 * null when a search would find nothing. `left`: the last shots of
 * those the player left behind. Only single pieces count: more at once were taken out
 * of the inventory by hand.
 */
export function spentAmmo(changes: readonly Pick<InventoryChange, 'id' | 'kind' | 'items'>[], ref: string, now: number, left: readonly string[] = []): SpentAmmo | null {
  let shots: string[] = [];
  for (const { id, kind, items } of changes) {
    const line = items.find((item) => 'ref' in item && item.ref === ref);
    if (!line) continue;
    if (kind === 'recover') shots = [];
    else if (kind === 'use' && items.length === 1 && line.quantity === -1 && now - madeAt(id) < SEARCH_MS) shots.push(id);
    if (left.includes(id)) shots = [];
  }
  const found = Math.floor(shots.length / 2);
  return found > 0 ? { shots: shots.length, found, last: shots[shots.length - 1] } : null;
}
