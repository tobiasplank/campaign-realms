/**
 * Prices, haggling and orders of a shop (phase H). Pure functions shared by
 * the customer's browser (cart, request) and the DM browser that books
 * requests automatically: both compute the same prices from the shop row,
 * so a request only counts when its coins match.
 *
 * Purchase price per piece:
 *   base x shop factor x (100 + item adjustments) x (100 + customer adjustments)
 *        x condition value x (100 + haggle shift)
 * Sale price per piece (the merchant buys):
 *   base x shop factor x (100 + item adjustments) x buyback x condition value
 *        x (100 - customer adjustments) x (100 - haggle shift)
 * Base is the stock line's own price, else the item's price. Lines without
 * a condition stage count as the default stage, as they do in the inventory.
 * Merchants buy only the categories of their services (Q2).
 *
 * Repairs (Q3) per piece: base x shop factor x (100 + item adjustments)
 *   x (100 + customer adjustments) x (worn stages mended x smith percent
 *   + worth the stages above the default add). The item goes to the smith
 *   with the order and comes back at the stage the smith reaches. Customer
 * adjustments are discounts and surcharges for the character or one of its
 * parties: a surcharge makes buying dearer and selling cheaper.
 */
import { defaultStage, stageOf, type ConditionStage, activeStages, STANDARD_STAGES, type ConditionSettings } from '../items/conditions';
import { itemUse } from '../items/use';
import type { ItemData } from '../srd/schema';
import { ITEM_REF, SHOP_LIMITS, baseStockKey, shopServices, type BaseStockLine, type DeclineReason, type RepairRecord, type ServiceCategory, type ShopCategory, type SmithSettings, type ShopPayload, type ShopSecretPayload, type StockLine, type TradeLine } from './shop';
import { isObject, UUID } from '../validate';

export interface Customer {
  characterId: string;
  partyIds: readonly string[];
}

/** What pricing needs to know about an item */
export interface ItemInfo {
  /** Price in copper; null when it has none */
  cost: number | null;
  category: ShopCategory;
  /** Service category (Q2): what the merchant must buy or repair */
  service?: ServiceCategory;
}

export function itemCategory(data: Pick<ItemData, 'magic' | 'weapon' | 'armor' | 'tool'>): ShopCategory {
  if (data.magic) return 'magic';
  if (data.weapon) return 'weapon';
  if (data.armor) return 'armor';
  if (data.tool) return 'tool';
  return 'gear';
}

/**
 * Service category of an item: drunk, applied or thrown consumables
 * (potions and oils, magic or not) are alchemy, then magic items, weapons,
 * armor and tools by their rules data, clothing by its use, eaten or
 * filling items food, else gear.
 */
export function serviceCategory(ref: string | undefined, data: ItemData): ServiceCategory {
  const use = itemUse({ ...(ref ? { ref } : {}), data });
  // Potions and oils, magic ones too, are an alchemist's goods
  if (use.consume && ['drink', 'apply', 'throw'].includes(use.consume.verb)) return 'alchemy';
  if (data.magic) return 'magic';
  if (data.weapon) return 'weapon';
  if (data.armor) return 'armor';
  if (data.tool) return 'tool';
  if (use.category === 'clothing') return 'clothing';
  if (use.nourish?.food || use.consume?.verb === 'eat') return 'food';
  return 'gear';
}

export const itemInfoOf = (data: ItemData, ref?: string): ItemInfo => ({ cost: data.cost ?? null, category: itemCategory(data), service: serviceCategory(ref, data) });

/** Whether the merchant buys an item of this kind; items it can't judge count as gear */
export const shopBuys = (shop: Pick<ShopPayload, 'buyback' | 'services'>, info: ItemInfo | null): boolean => shop.buyback > 0 && shopServices(shop).buys.includes(info?.service ?? 'gear');

const clampAdjustment = (value: number) => Math.min(SHOP_LIMITS.adjustment.max, Math.max(SHOP_LIMITS.adjustment.min, value));

/** Sum of the shop-wide adjustments for an item (category and item) */
export function itemAdjustment(shop: Pick<ShopPayload, 'adjustments'>, ref: string, category: ShopCategory): number {
  let sum = 0;
  for (const adjustment of shop.adjustments) {
    const target = adjustment.target;
    if ((target.kind === 'category' && target.category === category) || (target.kind === 'item' && target.ref === ref)) sum += adjustment.percent;
  }
  return clampAdjustment(sum);
}

/** Sum of the adjustments for a customer (the character and its parties) */
export function customerAdjustment(shop: Pick<ShopPayload, 'adjustments'>, customer: Customer): number {
  let sum = 0;
  for (const adjustment of shop.adjustments) {
    const target = adjustment.target;
    if ((target.kind === 'character' && target.id === customer.characterId) || (target.kind === 'party' && customer.partyIds.includes(target.id))) sum += adjustment.percent;
  }
  return clampAdjustment(sum);
}

/**
 * Price shift of a haggling check in percent (negative is better for the
 * customer): meeting the DC gives -5 %, every further 5 points -5 % more,
 * at most -20 %; failing by 5 or more costs +10 %.
 */
export function haggleShift(total: number, dc: number): number {
  if (total >= dc) return -Math.min(20, 5 * (1 + Math.floor((total - dc) / 5)));
  return dc - total >= 5 ? 10 : 0;
}

/** Highest check total a request may report (d20 plus generous bonuses) */
export const MAX_HAGGLE_TOTAL = 60;

const conditionValue = (stages: readonly ConditionStage[], condition: string | undefined): number => stageOf(stages, condition)?.value ?? 100;
const factor = (percent: number) => Math.max(0, percent) / 100;

/** Base price of a stock line in copper; null when the item has none */
export const lineBase = (line: StockLine, info: ItemInfo | null): number | null => line.price ?? info?.cost ?? null;

/** Price per piece of a stock line for a customer; null when it is not for sale */
export function buyPrice(shop: ShopPayload, line: StockLine, info: ItemInfo | null, customer: Customer, stages: readonly ConditionStage[], shift = 0): number | null {
  const base = lineBase(line, info);
  if (base === null) return null;
  if (base === 0) return 0;
  const category = line.category ?? info?.category ?? 'gear';
  const value =
    base *
    factor(shop.factor) *
    factor(100 + itemAdjustment(shop, line.ref, category)) *
    factor(100 + customerAdjustment(shop, customer)) *
    factor(conditionValue(stages, line.condition)) *
    factor(100 + shift);
  return Math.max(1, Math.round(value));
}

/** What the merchant pays per piece; null when it doesn't buy the item */
export function sellPrice(shop: ShopPayload, ref: string, condition: string | undefined, info: ItemInfo | null, customer: Customer, stages: readonly ConditionStage[], shift = 0): number | null {
  if (!shopBuys(shop, info)) return null;
  const own = shop.stock.find((line) => line.ref === ref && line.price !== undefined);
  const base = own?.price ?? info?.cost ?? null;
  if (base === null || base === 0) return null;
  const category = own?.category ?? info?.category ?? 'gear';
  const value =
    base *
    factor(shop.factor) *
    factor(100 + itemAdjustment(shop, ref, category)) *
    factor(shop.buyback) *
    factor(conditionValue(stages, condition)) *
    factor(100 - customerAdjustment(shop, customer)) *
    factor(100 - shift);
  return Math.floor(value);
}

// ---------------------------------------------------------------------------
// Repairs and improvements (Q3)
// ---------------------------------------------------------------------------

/** Stages a smith can raise an item at `from` to, best first; empty when it repairs nothing of its kind */
export function repairTargets(shop: Pick<ShopPayload, 'smith' | 'services'>, info: ItemInfo | null, stages: readonly ConditionStage[], from: string | undefined): ConditionStage[] {
  const smith = shop.smith;
  if (!smith || !shopServices(shop).repairs.includes(info?.service ?? 'gear')) return [];
  const current = stageOf(stages, from);
  const best = stages.findIndex((stage) => stage.id === smith.best);
  if (!current || best < 0) return [];
  const index = stages.indexOf(current);
  return stages.slice(best, Math.max(best, index)).filter((stage) => !stage.unusable);
}

/** Price per piece to raise an item from `from` to `target`; null when the smith can't */
export function repairPrice(shop: ShopPayload, ref: string, from: string | undefined, target: string, info: ItemInfo | null, customer: Customer, stages: readonly ConditionStage[]): number | null {
  const goal = repairTargets(shop, info, stages, from).find((stage) => stage.id === target);
  const current = stageOf(stages, from);
  const fallback = defaultStage(stages);
  const own = shop.stock.find((line) => line.ref === ref && line.price !== undefined);
  const base = own?.price ?? info?.cost ?? null;
  if (!goal || !current || !fallback || !shop.smith || base === null) return null;
  if (base === 0) return 0;
  const index = (stage: ConditionStage) => stages.indexOf(stage);
  const mended = Math.max(0, index(current) - Math.max(index(goal), index(fallback)));
  const added = index(goal) < index(fallback) ? Math.max(0, goal.value - Math.max(current.value, fallback.value)) : 0;
  const percent = mended * shop.smith.percent + added;
  const category = own?.category ?? info?.category ?? 'gear';
  const value = base * factor(shop.factor) * factor(100 + itemAdjustment(shop, ref, category)) * factor(100 + customerAdjustment(shop, customer)) * factor(percent);
  return Math.max(1, Math.round(value));
}

/** DC of the smith's check: 10 to mend up to the default stage, 5 more for every stage above it */
export function repairDcFor(stages: readonly ConditionStage[], target: string): number {
  const fallback = defaultStage(stages);
  const index = stages.findIndex((stage) => stage.id === target);
  const above = fallback && index >= 0 ? Math.max(0, stages.indexOf(fallback) - index) : 0;
  return 10 + 5 * above;
}

/**
 * Stage a rolled repair reaches: the target when the check meets the DC,
 * one stage short when it misses by less than 5, two otherwise; never
 * worse than the stage the item came in at.
 */
export function rolledRepair(stages: readonly ConditionStage[], from: string | undefined, target: string, smith: Pick<SmithSettings, 'bonus'>, d20: number): { to: string; roll: NonNullable<RepairRecord['roll']> } {
  const dc = repairDcFor(stages, target);
  const total = d20 + smith.bonus;
  const short = total >= dc ? 0 : dc - total < 5 ? 1 : 2;
  const current = stageOf(stages, from);
  const goal = stages.findIndex((stage) => stage.id === target);
  const start = current ? stages.indexOf(current) : goal;
  const reached = Math.min(start, goal + short);
  return { to: stages[Math.max(0, reached)]?.id ?? target, roll: { d20, total, dc } };
}

/** The stage a repair reaches when the smith's mode decides it without a DM role; null for mode dm */
export function smithOutcome(stages: readonly ConditionStage[], line: Pick<RepairRecord, 'from' | 'target'>, smith: SmithSettings, d20: () => number): Pick<RepairRecord, 'to' | 'roll'> | null {
  if (smith.mode === 'dm') return null;
  if (smith.mode === 'fixed') return { to: line.target };
  return rolledRepair(stages, line.from, line.target, smith, d20());
}

/** What a customer asks for: purchases by stock line, sales by item and stage, repairs, haggling totals */
export interface ShopOrder {
  buy: { stockId: string; quantity: number }[];
  sell: { ref: string; condition?: string; quantity: number }[];
  /** Items to raise to a stage (Q3) */
  repair?: { ref: string; condition?: string; target: string; quantity: number }[];
  /** Haggling check totals by line key (`haggleKey`) */
  haggle: Record<string, number>;
}

export const haggleKey = (side: 'buy' | 'sell', id: string, condition?: string): string => (side === 'buy' ? `buy:${id}` : `sell:${id}@${condition ?? ''}`);

const STAGE_ID = /^[a-z0-9_-]{1,40}$/;
type Unknown = Record<string, unknown>;
const hasOnly = (record: Unknown, keys: readonly string[]) => Object.keys(record).every((key) => keys.includes(key));
const quantity = (value: unknown) => Number.isInteger(value) && (value as number) >= 1 && (value as number) <= SHOP_LIMITS.quantity;

/** The shop part of a ledger request: which shop and what was ordered */
export interface ShopTradeRef {
  id: string;
  order: ShopOrder;
}

export function parseShopOrder(value: unknown): ShopOrder | null {
  if (!isObject(value) || !hasOnly(value, ['buy', 'sell', 'repair', 'haggle'])) return null;
  const { buy, sell, haggle } = value;
  const repair = value.repair ?? [];
  if (!Array.isArray(buy) || !Array.isArray(sell) || !Array.isArray(repair) || buy.length + sell.length + repair.length === 0 || buy.length + sell.length + repair.length > SHOP_LIMITS.tradeLines || !isObject(haggle)) return null;
  const parsedBuy: ShopOrder['buy'] = [];
  const stockIds = new Set<string>();
  for (const line of buy) {
    if (!isObject(line) || !hasOnly(line, ['stockId', 'quantity']) || typeof line.stockId !== 'string' || !UUID.test(line.stockId) || !quantity(line.quantity)) return null;
    const id = line.stockId.toLowerCase();
    if (stockIds.has(id)) return null;
    stockIds.add(id);
    parsedBuy.push({ stockId: id, quantity: line.quantity as number });
  }
  const parsedSell: ShopOrder['sell'] = [];
  const sold = new Set<string>();
  for (const line of sell) {
    if (!isObject(line) || !hasOnly(line, ['ref', 'condition', 'quantity']) || typeof line.ref !== 'string' || !ITEM_REF.test(line.ref) || !quantity(line.quantity)) return null;
    if (line.condition !== undefined && (typeof line.condition !== 'string' || !STAGE_ID.test(line.condition))) return null;
    const key = haggleKey('sell', line.ref, line.condition as string | undefined);
    if (sold.has(key)) return null;
    sold.add(key);
    parsedSell.push({ ref: line.ref, ...(line.condition !== undefined ? { condition: line.condition as string } : {}), quantity: line.quantity as number });
  }
  const parsedRepair: NonNullable<ShopOrder['repair']> = [];
  const repaired = new Set<string>();
  for (const line of repair) {
    if (!isObject(line) || !hasOnly(line, ['ref', 'condition', 'target', 'quantity']) || typeof line.ref !== 'string' || !ITEM_REF.test(line.ref) || !quantity(line.quantity)) return null;
    if (line.condition !== undefined && (typeof line.condition !== 'string' || !STAGE_ID.test(line.condition))) return null;
    if (typeof line.target !== 'string' || !STAGE_ID.test(line.target)) return null;
    const key = `${line.ref}@${line.condition ?? ''}`;
    if (repaired.has(key)) return null;
    repaired.add(key);
    parsedRepair.push({ ref: line.ref, ...(line.condition !== undefined ? { condition: line.condition } : {}), target: line.target, quantity: line.quantity as number });
  }
  const parsedHaggle: Record<string, number> = {};
  for (const [key, total] of Object.entries(haggle)) {
    if (!Number.isInteger(total) || (total as number) < -10 || (total as number) > MAX_HAGGLE_TOTAL) return null;
    const known = key.startsWith('buy:') ? stockIds.has(key.slice(4)) : sold.has(key);
    if (!known) return null;
    parsedHaggle[key] = total as number;
  }
  return { buy: parsedBuy, sell: parsedSell, ...(parsedRepair.length > 0 ? { repair: parsedRepair } : {}), haggle: parsedHaggle };
}

export function parseShopTradeRef(value: unknown): ShopTradeRef | null {
  if (!isObject(value) || !hasOnly(value, ['id', 'order']) || typeof value.id !== 'string' || !UUID.test(value.id)) return null;
  const order = parseShopOrder(value.order);
  return order ? { id: value.id.toLowerCase(), order } : null;
}

export interface PricedOrder {
  bought: TradeLine[];
  sold: TradeLine[];
  /** Repairs, priced; `to` is filled in when the smith is done */
  repaired: RepairRecord[];
  /** Copper the customer pays; negative when they get money */
  total: number;
  /** Why the order can't be booked; empty when it can */
  problems: DeclineReason[];
}

/** Prices an order with the shop's current rules and stock */
export function priceOrder(
  shop: ShopPayload,
  order: ShopOrder,
  infoOf: (ref: string) => ItemInfo | null,
  customer: Customer,
  stages: readonly ConditionStage[],
): PricedOrder {
  const problems = new Set<DeclineReason>();
  if (!shop.open) problems.add('closed');
  const shiftOf = (key: string) => {
    const total = order.haggle[key];
    if (total === undefined) return 0;
    if (!shop.haggle.enabled) {
      problems.add('haggle');
      return 0;
    }
    return haggleShift(total, shop.haggle.dc);
  };
  const bought: TradeLine[] = [];
  for (const line of order.buy) {
    const stock = shop.stock.find((entry) => entry.id === line.stockId);
    if (!stock) {
      problems.add('unknown-line');
      continue;
    }
    if (stock.quantity !== null && stock.quantity < line.quantity) problems.add('out-of-stock');
    const price = buyPrice(shop, stock, infoOf(stock.ref), customer, stages, shiftOf(haggleKey('buy', stock.id)));
    if (price === null) {
      problems.add('not-for-sale');
      continue;
    }
    bought.push({ ref: stock.ref, ...(stock.condition ? { condition: stock.condition } : {}), quantity: line.quantity, price, stockId: stock.id });
  }
  const sold: TradeLine[] = [];
  for (const line of order.sell) {
    const price = sellPrice(shop, line.ref, line.condition, infoOf(line.ref), customer, stages, shiftOf(haggleKey('sell', line.ref, line.condition)));
    if (price === null) {
      problems.add('not-buying');
      continue;
    }
    sold.push({ ref: line.ref, ...(line.condition ? { condition: line.condition } : {}), quantity: line.quantity, price });
  }
  const repaired: RepairRecord[] = [];
  for (const line of order.repair ?? []) {
    const price = repairPrice(shop, line.ref, line.condition, line.target, infoOf(line.ref), customer, stages);
    if (price === null) {
      problems.add('not-repairing');
      continue;
    }
    repaired.push({ ref: line.ref, ...(line.condition ? { from: line.condition } : {}), target: line.target, quantity: line.quantity, price });
  }
  const total = bought.reduce((sum, line) => sum + lineTotal(line), 0) - sold.reduce((sum, line) => sum + lineTotal(line), 0) + repaired.reduce((sum, line) => sum + lineTotal(line), 0);
  return { bought, sold, repaired, total, problems: [...problems] };
}

/** Price of a priced line: the piece price times the count */
export const lineTotal = (line: { price: number; quantity: number }): number => line.price * line.quantity;

/** Item lines of the ledger change for a priced order: purchases come in, sales and repairs go out */
export function orderItems(priced: Pick<PricedOrder, 'bought' | 'sold'> & { repaired?: readonly RepairRecord[] }): { ref: string; quantity: number; condition?: string }[] {
  const lines = new Map<string, { ref: string; quantity: number; condition?: string }>();
  const add = (line: TradeLine, sign: 1 | -1) => {
    const key = `${line.ref}@${line.condition ?? ''}`;
    const current = lines.get(key);
    lines.set(key, { ref: line.ref, ...(line.condition ? { condition: line.condition } : {}), quantity: (current?.quantity ?? 0) + sign * line.quantity });
  };
  for (const line of priced.bought) add(line, 1);
  for (const line of priced.sold) add(line, -1);
  for (const line of priced.repaired ?? []) add({ ref: line.ref, ...(line.from ? { condition: line.from } : {}), quantity: line.quantity, price: line.price }, -1);
  return [...lines.values()].filter((line) => line.quantity !== 0);
}

/** Whether a change's item lines are exactly what the order moves */
export function sameItems(change: readonly { ref?: string; name?: string; quantity: number; condition?: string }[], expected: readonly { ref: string; quantity: number; condition?: string }[]): boolean {
  const sum = new Map<string, number>();
  for (const item of change) {
    if (!item.ref) return false;
    const key = `${item.ref}@${item.condition ?? ''}`;
    sum.set(key, (sum.get(key) ?? 0) + item.quantity);
  }
  for (const item of expected) {
    const key = `${item.ref}@${item.condition ?? ''}`;
    sum.set(key, (sum.get(key) ?? 0) - item.quantity);
  }
  return [...sum.values()].every((value) => value === 0);
}

/**
 * The DM browser's check of a request: the order is priced with the current
 * shop, the items must match, the coins must be worth exactly the total and
 * the merchant must be able to pay.
 */
export function checkTrade(
  shop: ShopPayload,
  secret: Pick<ShopSecretPayload, 'cash'>,
  order: ShopOrder,
  change: { items: readonly { ref?: string; name?: string; quantity: number; condition?: string }[]; coinValue: number | null },
  infoOf: (ref: string) => ItemInfo | null,
  customer: Customer,
  stages: readonly ConditionStage[],
): PricedOrder {
  const priced = priceOrder(shop, order, infoOf, customer, stages);
  const problems = new Set(priced.problems);
  if (!sameItems(change.items, orderItems(priced))) problems.add('invalid');
  if (change.coinValue === null || change.coinValue !== -priced.total) problems.add('price');
  if (secret.cash !== null && priced.total < 0 && secret.cash < -priced.total) problems.add('cash');
  return { ...priced, problems: [...problems] };
}

/** The shop after a booked trade: stock down for purchases (sales don't restock) */
export function bookStock(shop: ShopPayload, bought: readonly TradeLine[], sign: 1 | -1 = 1): ShopPayload {
  const taken = new Map<string, number>();
  for (const line of bought) if (line.stockId) taken.set(line.stockId, (taken.get(line.stockId) ?? 0) + line.quantity);
  return {
    ...shop,
    stock: shop.stock.map((line) => (line.quantity === null || !taken.has(line.id) ? line : { ...line, quantity: Math.max(0, line.quantity - sign * (taken.get(line.id) ?? 0)) })),
  };
}

/**
 * Restock (phase H2): every default line raises the matching stock line
 * (same item and condition) to at least its default quantity; missing lines
 * are created with the default's price and snapshot. Unlimited lines and
 * lines above the default stay as they are. Returns the shop and how many
 * lines changed.
 */
export function restockShop(shop: ShopPayload, base: readonly BaseStockLine[], newId: () => string): { shop: ShopPayload; changed: number } {
  let changed = 0;
  const stock = [...shop.stock];
  for (const line of base) {
    const index = stock.findIndex((entry) => baseStockKey(entry) === baseStockKey(line));
    if (index < 0) {
      if (stock.length >= SHOP_LIMITS.stock) continue;
      stock.push({ ...line, id: newId() });
      changed++;
      continue;
    }
    const current = stock[index];
    if (current.quantity === null || current.quantity >= line.quantity) continue;
    stock[index] = { ...current, quantity: line.quantity };
    changed++;
  }
  return { shop: changed ? { ...shop, stock } : shop, changed };
}

/** The merchant's cash after a trade (or its undo with sign -1) */
export function bookCash(cash: number | null, total: number, sign: 1 | -1 = 1): number | null {
  return cash === null ? null : Math.max(0, cash + sign * total);
}

/** What a plundered shop hands to the distribution wizard */
export interface ShopPlunder {
  shop: ShopPayload;
  secret: ShopSecretPayload;
  items: { ref: string; quantity: number; condition?: string }[];
  /** Standard coins of the cash, largest first (gold, silver, copper) */
  coins: Record<string, number>;
}

/**
 * Empties a shop after its merchant was defeated or robbed (question 17):
 * every counted stock line goes out with its condition and drops to 0, the
 * cash goes out as gold, silver and copper and drops to 0. Lines with
 * unlimited quantity and unlimited cash can't be handed out and stay.
 */
export function plunderShop(shop: ShopPayload, secret: ShopSecretPayload): ShopPlunder {
  const items = shop.stock.flatMap((line) => (line.quantity && line.quantity > 0 ? [{ ref: line.ref, quantity: line.quantity, ...(line.condition ? { condition: line.condition } : {}) }] : []));
  const stock = shop.stock.map((line) => (line.quantity && line.quantity > 0 ? { ...line, quantity: 0 } : line));
  const cash = secret.cash ?? 0;
  const coins: Record<string, number> = {};
  const gp = Math.floor(cash / 100);
  const sp = Math.floor((cash % 100) / 10);
  const cp = cash % 10;
  if (gp > 0) coins.gp = gp;
  if (sp > 0) coins.sp = sp;
  if (cp > 0) coins.cp = cp;
  return { shop: { ...shop, stock }, secret: secret.cash === null ? secret : { ...secret, cash: 0 }, items, coins };
}

/** Every stage old repairs may name, also of a mode of the item conditions no longer in force */
export const recordedStages = (settings: ConditionSettings | null | undefined): readonly ConditionStage[] => [...activeStages(settings), ...(settings?.quality ?? []), ...(settings?.stages ?? []), ...STANDARD_STAGES];
