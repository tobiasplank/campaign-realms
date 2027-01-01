/**
 * Loot generator (encounter overhaul, plan section 10). The SRD 5.2.1 has
 * no treasure tables (those are DMG material and off limits), so the value
 * of a fight is our own formula built from SRD values only:
 *
 *   value (GP) = sum over defeated opponents of (XP x type factor) x 0.1 x spread
 *
 * with the spread a random factor from 0.5 to 1.5. About 70 % become coins
 * in denominations that fit the amount (bands of our own, by value); the rest buys
 * items from the pool at their SRD prices, consumables first, and at most
 * one magic item once the item share reaches its rarity value (SRD "Magic
 * Item Rarities and Values"; consumables at half). Whatever the items leave
 * over goes back to the coins. Ammunition comes in whole bundles.
 *
 * The result is a suggestion: DM roles always confirm and may trim it in the
 * distribution before anything reaches the players.
 */
import type { ItemRarity } from '../srd/schema';
import type { LootLine } from './prepared';

/** Creature types (SRD) and how much they carry: humanoids coins and gear, beasts nothing */
export const TYPE_FACTORS: Readonly<Record<string, number>> = {
  humanoid: 1.5,
  dragon: 2,
  giant: 1,
  fiend: 1,
  celestial: 1,
  fey: 0.8,
  undead: 0.8,
  aberration: 0.6,
  elemental: 0.4,
  monstrosity: 0.5,
  construct: 0.3,
  ooze: 0.2,
  beast: 0,
  plant: 0,
};
/** Unknown types (campaign creatures without one) */
export const DEFAULT_TYPE_FACTOR = 1;

export const VALUE_PER_XP_GP = 0.1;
export const SPREAD: readonly [number, number] = [0.5, 1.5];
export const COIN_SHARE = 0.7;
/** Most items the generator picks, magic item included */
export const MAX_ITEMS = 3;

/** Value of a magic item by rarity in GP (SRD 5.2.1); consumables count half */
export const RARITY_VALUES_GP: Readonly<Record<ItemRarity, number>> = {
  common: 100,
  uncommon: 400,
  rare: 4000,
  'very-rare': 40000,
  legendary: 200000,
  artifact: Number.POSITIVE_INFINITY,
};

const COIN_VALUES_CP = { cp: 1, sp: 10, ep: 50, gp: 100, pp: 1000 } as const;
type Coin = keyof typeof COIN_VALUES_CP;

/**
 * Coin mix by the amount in copper pieces (our own bands, not tied to
 * challenge ratings): small sums pay in copper and silver, large ones in
 * gold and platinum, so a purse never holds thousands of small coins.
 */
const COIN_BANDS: readonly { upToCp: number; mix: readonly [Coin, number][] }[] = [
  { upToCp: 2_000, mix: [['sp', 0.7], ['cp', 0.3]] },
  { upToCp: 50_000, mix: [['gp', 0.6], ['sp', 0.4]] },
  { upToCp: 500_000, mix: [['gp', 0.7], ['pp', 0.3]] },
  { upToCp: Number.POSITIVE_INFINITY, mix: [['pp', 0.6], ['gp', 0.4]] },
];

export interface DefeatedOpponent {
  xp: number;
  creatureType: string | null;
}

export interface PoolItem {
  ref: string;
  /** Price in copper pieces (mundane items), of all `pieces` together */
  cost?: number;
  /** Pieces handed out at once: a bundle of ammunition; one when left out */
  pieces?: number;
  rarity?: ItemRarity;
  consumable: boolean;
}

export interface GeneratedLoot {
  /** Coins of the standard currency */
  coins: Partial<Record<Coin, number>>;
  items: LootLine[];
  /** Value of the whole loot in copper pieces */
  valueCp: number;
}

export const typeFactor = (type: string | null): number => (type && type in TYPE_FACTORS ? TYPE_FACTORS[type] : DEFAULT_TYPE_FACTOR);

/** The value before the spread, in copper pieces */
export function baseValueCp(opponents: readonly DefeatedOpponent[]): number {
  return Math.round(opponents.reduce((sum, item) => sum + Math.max(0, item.xp) * typeFactor(item.creatureType), 0) * VALUE_PER_XP_GP * 100);
}

/**
 * Price of a pool item in copper pieces; null when it has none. A magic item's
 * own price wins over its rarity value: the SRD magic items carry the value of
 * their rarity, their base item and the Spell Scroll values in `cost`
 * (plan 20261217_plan_srd_magic_items.md).
 */
export function itemValueCp(item: PoolItem): number | null {
  if (item.rarity && item.rarity !== 'artifact' && item.cost && item.cost > 0) return item.cost;
  if (item.rarity) {
    const gp = RARITY_VALUES_GP[item.rarity];
    return Number.isFinite(gp) ? Math.round(gp * (item.consumable ? 0.5 : 1) * 100) : null;
  }
  return item.cost && item.cost > 0 ? item.cost : null;
}

/** Coins worth `valueCp`, split by the band's mix; the rest of a share goes to the next smaller coin */
export function coinsFor(valueCp: number): Partial<Record<Coin, number>> {
  const band = COIN_BANDS.find((entry) => valueCp <= entry.upToCp) ?? COIN_BANDS[COIN_BANDS.length - 1];
  const coins: Partial<Record<Coin, number>> = {};
  let left = Math.max(0, Math.round(valueCp));
  // Larger coins first, so the remainder ends in the smaller ones
  const mix = [...band.mix].sort((a, b) => COIN_VALUES_CP[b[0]] - COIN_VALUES_CP[a[0]]);
  mix.forEach(([coin, share], index) => {
    const value = index === mix.length - 1 ? left : Math.round(valueCp * share);
    const count = Math.floor(Math.min(value, left) / COIN_VALUES_CP[coin]);
    if (count > 0) coins[coin] = (coins[coin] ?? 0) + count;
    left -= count * COIN_VALUES_CP[coin];
  });
  if (left > 0) coins.cp = (coins.cp ?? 0) + left;
  return coins;
}

const pick = <T>(list: readonly T[], random: () => number): T => list[Math.min(list.length - 1, Math.floor(random() * list.length))];

/** Items bought with `budgetCp`: one magic item when affordable (consumables first), then mundane items worth at least a twentieth of the budget */
export function pickItems(budgetCp: number, pool: readonly PoolItem[], random: () => number): { items: LootLine[]; spentCp: number } {
  let budget = budgetCp;
  const items: LootLine[] = [];
  const priced = pool.flatMap((item) => {
    const value = itemValueCp(item);
    return value === null ? [] : [{ item, value }];
  });
  const magic = priced.filter((entry) => entry.item.rarity && entry.value <= budget);
  if (magic.length > 0) {
    const consumables = magic.filter((entry) => entry.item.consumable);
    const chosen = pick(consumables.length > 0 ? consumables : magic, random);
    items.push({ ref: chosen.item.ref, quantity: 1 });
    budget -= chosen.value;
  }
  const floor = budgetCp / 20;
  while (items.length < MAX_ITEMS) {
    const affordable = priced.filter((entry) => !entry.item.rarity && entry.value <= budget && entry.value >= floor);
    if (affordable.length === 0) break;
    // Consumables count twice in the draw
    const weighted = affordable.flatMap((entry) => (entry.item.consumable ? [entry, entry] : [entry]));
    const chosen = pick(weighted, random);
    const line = items.find((entry) => entry.ref === chosen.item.ref);
    const pieces = chosen.item.pieces ?? 1;
    if (line) line.quantity += pieces;
    else items.push({ ref: chosen.item.ref, quantity: pieces });
    budget -= chosen.value;
  }
  return { items, spentCp: budgetCp - budget };
}

/** Loot of the defeated opponents; `random` returns numbers from 0 (inclusive) to 1 */
export function generateLoot(opponents: readonly DefeatedOpponent[], pool: readonly PoolItem[], random: () => number = Math.random): GeneratedLoot {
  const spread = SPREAD[0] + random() * (SPREAD[1] - SPREAD[0]);
  const valueCp = Math.round(baseValueCp(opponents) * spread);
  if (valueCp <= 0) return { coins: {}, items: [], valueCp: 0 };
  const { items, spentCp } = pickItems(Math.round(valueCp * (1 - COIN_SHARE)), pool, random);
  return { coins: coinsFor(valueCp - spentCp), items, valueCp };
}
