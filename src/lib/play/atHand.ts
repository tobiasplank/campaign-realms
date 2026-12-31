/**
 * What a character has at hand (redesign, character sheet): the weapons they
 * hold, their favorite spells and their healing potions. Taken from what the
 * sheet already stores; nothing of its own is saved.
 */
import type { HeldItem } from '../campaign/inventory';
import type { WeaponAttack } from './attacks';
import { healingOf, type Equipped } from './equipment';
import type { SpellbookEntry } from './spellbook';

type ItemOf = (ref: string) => Parameters<typeof healingOf>[0];
export type HeldPotion = Extract<HeldItem, { ref: string }>;

export interface AtHand {
  weapons: WeaponAttack[];
  spells: SpellbookEntry[];
  potions: HeldPotion[];
}

interface Sources {
  equipped: Equipped;
  attacks: readonly WeaponAttack[];
  favorites: readonly string[];
  spells: readonly SpellbookEntry[];
  items: readonly HeldItem[];
  itemOf: ItemOf;
}

export function atHand({ equipped, attacks, favorites, spells, items, itemOf }: Sources): AtHand {
  const weapons: WeaponAttack[] = [];
  for (const held of [equipped.mainHand, equipped.offHand]) {
    const attack = held && attacks.find((entry) => entry.ref === held.ref && (entry.condition ?? null) === (held.condition ?? null));
    // Two of the same weapon are one attack
    if (attack && !weapons.includes(attack)) weapons.push(attack);
  }
  return {
    weapons,
    // In the order they were marked; one that is only in the spellbook can't be cast now, unless as a Ritual
    spells: favorites.flatMap((ref) => spells.find((entry) => entry.ref === ref && (!entry.bookOnly || entry.ritual)) ?? []),
    potions: items.filter((item): item is HeldPotion => 'ref' in item && item.quantity > 0 && healingOf(itemOf(item.ref)) !== null),
  };
}
