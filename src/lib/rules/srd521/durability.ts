/**
 * Durability of items for the automatic wear of the item condition house
 * rule (phase L2, plan section 13): uses per stage before an item loses a
 * stage. Weapons count attack rolls, armor and shields count hits taken.
 * The SRD has no wear; these are house rule defaults, not SRD data.
 */
import type { ItemData } from '../../srd/schema.ts';

export const DURABILITY_DEFAULTS = {
  simpleMelee: 30,
  simpleRanged: 30,
  martialMelee: 50,
  martialRanged: 40,
  light: 25,
  medium: 40,
  heavy: 60,
  shield: 30,
} as const;

export const DURABILITY_LIMITS = { uses: 10_000 } as const;

/** Magic items last longer the rarer they are; artifacts never wear */
const RARITY_FACTOR = { common: 1, uncommon: 2, rare: 3, 'very-rare': 5, legendary: 5, artifact: null } as const;

const SRD_ITEM = 'srd:item:';

/** Uses per stage, or null when the item doesn't wear (gear, ammunition, indestructible) */
export function durabilityOf(ref: string, data: ItemData): number | null {
  const own = data.durability;
  if (own?.indestructible) return null;
  // Ammunition is used up, not worn down
  if (data.bundle) return null;
  let base: number | null = own?.uses ?? null;
  if (base === null) {
    if (data.weapon) {
      const { category, range } = data.weapon;
      base = category === 'martial' ? (range === 'ranged' ? DURABILITY_DEFAULTS.martialRanged : DURABILITY_DEFAULTS.martialMelee) : range === 'ranged' ? DURABILITY_DEFAULTS.simpleRanged : DURABILITY_DEFAULTS.simpleMelee;
    } else if (data.armor) {
      base = DURABILITY_DEFAULTS[data.armor.training];
    } else {
      return null;
    }
    // Special metals of the SRD (Adamantine and Mithral Armor); campaign items set their own `durability.uses`
    const slug = ref.startsWith(SRD_ITEM) ? ref.slice(SRD_ITEM.length) : '';
    if (slug.includes('adamantine')) base *= 5;
    else if (slug.includes('mithral')) base *= 3;
  }
  if (data.magic) {
    const factor = RARITY_FACTOR[data.magic.rarity];
    if (factor === null) return null;
    if (own?.uses === undefined) base *= factor;
  }
  return Math.min(DURABILITY_LIMITS.uses, Math.max(1, base));
}

/** What a use is worth: a natural 1 on an attack or a critical hit taken counts three times */
export const wearPoints = (heavy: boolean): number => (heavy ? 3 : 1);
