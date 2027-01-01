/**
 * Weight, length and liquid of items, and what a character carries
 * (SRD 5.2.1, "Carrying Capacity" and the equipment table).
 *
 * - Every item has a weight: the SRD weight, or for items the SRD lists
 *   without one ("—") a small estimate below, so totals add up.
 * - Ammunition weighs by the piece, a twentieth of a bundle of 20.
 * - Coins weigh 1 pound per 50.
 * - Carrying capacity is Strength score x 15 pounds, x0.5 for Tiny, x2
 *   Large, x4 Huge, x8 Gargantuan. A creature can't carry more; it can only
 *   drag, lift or push up to twice that at a Speed of 5 feet.
 * - Rope, chain, string and poles are measured by length (feet per item).
 * - Liquid containers hold pints; water weighs 1 pound per pint (8 pounds
 *   per gallon). Their fill is kept in the play state (`liquids`).
 */
import type { ItemData, Size } from '../srd/schema.ts';

type ItemLike = { ref?: string; data: ItemData } | null | undefined;

const slugOf = (item: ItemLike) => (item?.ref?.startsWith('srd:item:') ? item.ref.slice('srd:item:'.length) : null);

/** Estimates for SRD items listed without a weight (negligible in the SRD table) */
export const NEGLIGIBLE_WEIGHTS: Record<string, number> = {
  sling: 0.25,
  dice: 0.05,
  dragonchess: 0.5,
  'playing-cards': 0.1,
  'three-dragon-ante': 0.1,
  antitoxin: 0.1,
  bell: 0.1,
  candle: 0.1,
  ink: 0.1,
  'ink-pen': 0.05,
  'magnifying-glass': 0.25,
  map: 0.1,
  paper: 0.01,
  parchment: 0.01,
  perfume: 0.1,
  'basic-poison': 0.1,
  'signal-whistle': 0.05,
  string: 0.1,
  vial: 0.1,
  'sprig-of-mistletoe': 0.05,
  emblem: 0.1,
  spellbook: 3,
  'spell-scroll-cantrip': 0.05,
  'spell-scroll-level-1': 0.05,
};

/**
 * Ammunition: the SRD weight is that of the bundle it is sold in
 * (`data.bundle`), while sheets, shops, chests and loot count single pieces.
 * Any other weight was set by hand and counts per piece as it stands.
 */
export const BUNDLE_WEIGHTS: Record<string, number> = { arrows: 1, bolts: 1.5, 'firearm-bullets': 2, needles: 1, 'sling-bullets': 1.5 };

/** Items measured by length: feet per item */
export const ITEM_LENGTHS: Record<string, number> = { rope: 50, chain: 10, string: 10, pole: 10 };

/**
 * Liquid per item in pints: containers that can be filled (`capacity`,
 * `empty` = weight without contents where the SRD weight is the full one)
 * and items that are a liquid (`contains`: a flask of Oil is one pint).
 */
export const ITEM_LIQUIDS: Record<string, { capacity?: number; empty?: number; contains?: number }> = {
  waterskin: { capacity: 4, empty: 1 },
  flask: { capacity: 1 },
  jug: { capacity: 8 },
  'glass-bottle': { capacity: 1.5 },
  'iron-pot': { capacity: 8 },
  bucket: { capacity: 24 },
  barrel: { capacity: 320 },
  vial: { capacity: 0.25 },
  oil: { contains: 1 },
  'holy-water': { contains: 1 },
  acid: { contains: 0.25 },
  'alchemists-fire': { contains: 1 },
  antitoxin: { contains: 0.25 },
  'potion-of-healing': { contains: 0.25 },
  perfume: { contains: 0.25 },
  'basic-poison': { contains: 0.25 },
};

export const POUNDS_PER_PINT = 1;
export const COINS_PER_POUND = 50;
export const PINTS_PER_GALLON = 8;

/** Weight of one piece in pounds (empty, for liquid containers) */
export function itemWeight(item: ItemLike): number {
  const slug = slugOf(item);
  const liquid = slug ? ITEM_LIQUIDS[slug] : undefined;
  if (liquid?.empty !== undefined) return liquid.empty;
  const bundle = item?.data.bundle;
  if (slug && bundle && item.data.weight === BUNDLE_WEIGHTS[slug]) return item.data.weight / bundle.quantity;
  return item?.data.weight ?? (slug ? NEGLIGIBLE_WEIGHTS[slug] : undefined) ?? 0;
}

/** Length in feet: campaign items carry it in their use data, SRD items come from the table */
export const itemLength = (item: ItemLike): number | null => {
  const own = item?.data.use?.length;
  if (own !== undefined) return own > 0 ? own : null;
  const slug = slugOf(item);
  return slug ? (ITEM_LENGTHS[slug] ?? null) : null;
};

/** Liquid in pints: campaign items carry it in their use data, SRD items come from the table */
export const liquidOf = (item: ItemLike): { capacity?: number; empty?: number; contains?: number } | null => {
  const own = item?.data.use?.liquid;
  if (own) return own;
  const slug = slugOf(item);
  return slug ? (ITEM_LIQUIDS[slug] ?? null) : null;
};

/** Pints of water in the containers of one item: stored fill, else full (starting gear comes filled) */
export function waterIn(ref: string, held: number, capacity: number, liquids: Record<string, number> | undefined): number {
  const full = held * capacity;
  const stored = liquids?.[ref];
  return stored === undefined ? full : Math.max(0, Math.min(stored, full));
}

const SIZE_FACTOR: Record<Size, number> = { tiny: 0.5, small: 1, medium: 1, large: 2, huge: 4, gargantuan: 8 };

/** Carrying capacity in pounds */
export const carryingCapacity = (strength: number, size: Size | null) => strength * 15 * SIZE_FACTOR[size ?? 'medium'];

/** Food in pounds and water in gallons a creature of this size needs per day (SRD "Malnutrition", "Dehydration") */
export function dailyNeeds(size: Size | null): { food: number; water: number } {
  const needs: Record<Size, { food: number; water: number }> = {
    tiny: { food: 0.25, water: 0.25 },
    small: { food: 1, water: 1 },
    medium: { food: 1, water: 1 },
    large: { food: 4, water: 4 },
    huge: { food: 16, water: 16 },
    gargantuan: { food: 64, water: 64 },
  };
  return needs[size ?? 'medium'];
}

/** Total weight of held lines plus coins; lines in packs a companion carries are left out by the caller */
export function carriedWeight(
  lines: readonly { ref: string; quantity: number }[],
  itemOf: (ref: string) => ItemLike,
  coinCount: number,
  liquids: Record<string, number> | undefined,
): number {
  let total = coinCount / COINS_PER_POUND;
  const held = new Map<string, number>();
  for (const line of lines) held.set(line.ref, (held.get(line.ref) ?? 0) + line.quantity);
  for (const [ref, quantity] of held) {
    const item = itemOf(ref);
    total += itemWeight(item) * quantity;
    const capacity = liquidOf(item)?.capacity;
    if (capacity) total += waterIn(ref, quantity, capacity, liquids) * POUNDS_PER_PINT;
  }
  return Math.round(total * 100) / 100;
}
