/**
 * How an item is used on the character sheet: where it can be worn or held
 * (paper doll slots), whether it is used up by eating, drinking, applying or
 * throwing it, what fuel it burns, and whether it holds other items.
 *
 * Items without a use (ink, paper, a bell, a ladder) stay roleplay items:
 * they sit in the inventory and in packs, but go into no slot and can't be
 * used up on the portrait. Only items with a real effect when held, worn,
 * eaten or drunk get a use.
 *
 * SRD items get theirs from the table below (keyed by slug); weapons and
 * armor follow from their rules data. Campaign items carry `use` in their
 * item data (content wizard), so homebrew such as an apple can be eaten.
 */
import type { ItemData, ItemUse } from '../srd/schema.ts';

export type { ItemUse };

/** Categories of the item cards; weapons and armor come from the rules data */
export const ITEM_CATEGORIES = ['weapon', 'armor', 'clothing', 'focus', 'light', 'consumable', 'container', 'ammunition', 'tool', 'gear'] as const;
export type ItemCategory = (typeof ITEM_CATEGORIES)[number];

const HANDS = ['mainHand', 'offHand'] as const;
const OIL = 'srd:item:oil';

const light = (hours: number, fuel?: string, belt = false): ItemUse => ({ category: 'light', slots: [...HANDS, ...(belt ? (['belt'] as const) : [])], light: { hours, ...(fuel ? { fuel } : {}) } });
const focus: ItemUse = { category: 'focus', slots: [...HANDS] };
const clothing: ItemUse = { category: 'clothing', slots: ['chest'] };

/** SRD 5.2.1 items with a use beyond weapon and armor data */
export const SRD_ITEM_USE: Record<string, ItemUse> = {
  // Light sources: held in a hand, lanterns also hung on the belt; lamps and lanterns burn Oil (one flask lasts 6 hours)
  torch: light(1),
  candle: light(1),
  lamp: light(6, OIL),
  'bullseye-lantern': light(6, OIL, true),
  'hooded-lantern': light(6, OIL, true),
  // Spellcasting foci and holy symbols: held; an amulet can be worn, an emblem borne on the Shield
  crystal: focus,
  orb: focus,
  rod: focus,
  staff: focus,
  wand: focus,
  'wooden-staff': focus,
  'yew-wand': focus,
  'sprig-of-mistletoe': focus,
  reliquary: focus,
  amulet: { category: 'focus', slots: ['neck', ...HANDS] },
  emblem: { category: 'focus', slots: ['offHand'] },
  'component-pouch': { category: 'focus', slots: ['belt'] },
  // Clothing: a Robe over the clothes, clothes on the body
  robe: { category: 'clothing', slots: ['cloak'] },
  'fine-clothes': clothing,
  'travelers-clothes': clothing,
  costume: clothing,
  // Used up
  rations: { category: 'consumable', consume: { verb: 'eat' }, nourish: { food: 1 } },
  'potion-of-healing': { category: 'consumable', consume: { verb: 'drink', heal: '2d4+2' } },
  antitoxin: { category: 'consumable', consume: { verb: 'drink' } },
  'basic-poison': { category: 'consumable', consume: { verb: 'apply' } },
  'healers-kit': { category: 'consumable', consume: { verb: 'apply' } },
  acid: { category: 'consumable', consume: { verb: 'throw' }, slots: [...HANDS] },
  'alchemists-fire': { category: 'consumable', consume: { verb: 'throw' }, slots: [...HANDS] },
  'holy-water': { category: 'consumable', consume: { verb: 'throw' }, slots: [...HANDS] },
  'ball-bearings': { category: 'consumable', consume: { verb: 'scatter' } },
  caltrops: { category: 'consumable', consume: { verb: 'scatter' } },
  // Fuel: only poured into a lamp or lantern
  oil: { category: 'light', fuelFor: ['srd:item:lamp', 'srd:item:bullseye-lantern', 'srd:item:hooded-lantern'] },
  // Filled with water and drunk from (fill in the play state, src/lib/items/load.ts)
  waterskin: { category: 'container' },
  // Thrown in place of an attack
  net: { category: 'gear', slots: [...HANDS] },
  // Containers: hold other items (capacity in pounds); a pouch and quiver hang on the belt
  backpack: { category: 'container', container: { capacity: 30 } },
  sack: { category: 'container', container: { capacity: 30 } },
  basket: { category: 'container', container: { capacity: 40 } },
  pouch: { category: 'container', slots: ['belt'], container: { capacity: 6 } },
  quiver: { category: 'container', slots: ['belt'], container: { capacity: 2 } },
  'crossbow-bolt-case': { category: 'container', slots: ['belt'], container: { capacity: 2 } },
  // Ammunition is spent by attacks, not on the portrait
  arrows: { category: 'ammunition' },
  bolts: { category: 'ammunition' },
  'firearm-bullets': { category: 'ammunition' },
  'sling-bullets': { category: 'ammunition' },
  needles: { category: 'ammunition' },
};

type ItemLike = { ref?: string; data: ItemData } | null | undefined;

const srdSlug = (ref: string | undefined) => (ref?.startsWith('srd:item:') ? ref.slice('srd:item:'.length) : null);

/**
 * The use of an item. Order: the item's own `use` (campaign items), the SRD
 * table, then weapon (hands) and armor (body, Shield in the off hand).
 * Tools are held for their check but have no slot; everything else is a
 * roleplay item.
 */
export function itemUse(item: ItemLike): ItemUse {
  const data = item?.data;
  if (data?.use) return data.use;
  const slug = srdSlug(item?.ref);
  if (slug && SRD_ITEM_USE[slug]) return SRD_ITEM_USE[slug];
  if (data?.weapon) return { category: 'weapon', slots: data.weapon.properties.includes('two-handed') ? ['mainHand'] : [...HANDS] };
  if (data?.armor) return { category: 'armor', slots: [data.armor.training === 'shield' ? 'offHand' : 'chest'] };
  if (data?.tool) return { category: 'tool' };
  return { category: 'gear' };
}

export const itemCategory = (item: ItemLike): ItemCategory => itemUse(item).category ?? 'gear';
