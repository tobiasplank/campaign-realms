/**
 * The Trinkets table of the SRD 5.2.1 (d100, CC-BY-4.0; English and German
 * text taken from the SRD documents). The loot generator gives a trinket in
 * one of four fights in automatic mode (plan section 10); trinkets are
 * shown in the distribution as a find for the story, not as inventory items.
 * The table is kept by hand in src/data/trinkets.json, outside the generated
 * SRD output (audit fix plan WP-22, F-A10-18).
 */
import table from '../../data/trinkets.json';
import type { LocalizedText } from '../srd/content';

export interface Trinket {
  n: number;
  name: LocalizedText;
}

export const TRINKETS = table as readonly Trinket[];

/** Chance of a trinket per fight */
export const TRINKET_CHANCE = 0.25;

/** The table number of a trinket the fight yields, or null (one in four fights) */
export function rollTrinket(random: () => number): number | null {
  if (random() >= TRINKET_CHANCE) return null;
  return Math.min(100, 1 + Math.floor(random() * 100));
}

export const trinketOf = (n: number): Trinket | undefined => TRINKETS.find((entry) => entry.n === n);
