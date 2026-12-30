/**
 * Ammunition of a character at the table (sheet, Actions tab): what a shot
 * takes from the inventory and how the count reads. Shooting without any left
 * stays possible, then nothing is taken.
 */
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
