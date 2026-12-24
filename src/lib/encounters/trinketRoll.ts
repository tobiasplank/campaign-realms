/**
 * Whether a fight yields a trinket and which one, without the table itself
 * (trinkets.ts): the pages of a fight roll the number, only the distribution
 * needs the texts.
 */

/** Chance of a trinket per fight */
export const TRINKET_CHANCE = 0.25;

/** The table number of a trinket the fight yields, or null (one in four fights) */
export function rollTrinket(random: () => number): number | null {
  if (random() >= TRINKET_CHANCE) return null;
  return Math.min(100, 1 + Math.floor(random() * 100));
}
