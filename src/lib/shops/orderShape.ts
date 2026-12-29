/**
 * What a customer orders in a shop, as ledger requests carry it (phase H;
 * split from order.ts): the shape and its strict parser. Every reader of the
 * ledger needs these, prices and booking only the shop does.
 */
import { withRevision } from '../srd/content';
import { isObject, UUID } from '../validate';
import { parseItemRef, SHOP_LIMITS } from './limits';

/** Highest check total a request may report (d20 plus generous bonuses) */
export const MAX_HAGGLE_TOTAL = 60;

/** What a customer asks for: purchases by stock line, sales by item and stage, repairs, haggling totals */
export interface ShopOrder {
  buy: { stockId: string; quantity: number }[];
  sell: { ref: string; condition?: string; quantity: number }[];
  /** Items to raise to a stage (Q3) */
  repair?: { ref: string; condition?: string; target: string; quantity: number }[];
  /** Papers from the shelf by their id there (at most `SHOP_LIMITS.orderPapers`) */
  papers?: string[];
  /** Haggling check totals by line key (`haggleKey`) */
  haggle: Record<string, number>;
}

export const haggleKey = (side: 'buy' | 'sell', id: string, condition?: string): string => (side === 'buy' ? `buy:${id}` : `sell:${id}@${condition ?? ''}`);

export const paperHaggleKey = (id: string): string => `paper:${id}`;

/** `sell:<item>@<stage>` as it reads once the item names its revision; other keys stay */
function haggleKeyWithRevision(key: string): string {
  const cut = key.lastIndexOf('@');
  return key.startsWith('sell:') && cut > 0 ? `sell:${withRevision(key.slice('sell:'.length, cut))}${key.slice(cut)}` : key;
}

const STAGE_ID = /^[a-z0-9_-]{1,40}$/;
type Unknown = Record<string, unknown>;
const hasOnly = (record: Unknown, keys: readonly string[]) => Object.keys(record).every((key) => keys.includes(key));
const quantity = (value: unknown) => Number.isInteger(value) && (value as number) >= 1 && (value as number) <= SHOP_LIMITS.quantity;

/** The shop part of a ledger request: which shop and what was ordered */
export interface ShopTradeRef {
  id: string;
  order: ShopOrder;
}

/** Different ids of papers, at most `max`; null when anything is off */
export function parsePaperIds(value: unknown, max: number): string[] | null {
  if (!Array.isArray(value) || value.length > max) return null;
  const ids = value.flatMap((id: unknown) => (typeof id === 'string' && UUID.test(id) ? [id.toLowerCase()] : []));
  return ids.length === value.length && new Set(ids).size === ids.length ? ids : null;
}

export function parseShopOrder(value: unknown): ShopOrder | null {
  if (!isObject(value) || !hasOnly(value, ['buy', 'sell', 'repair', 'papers', 'haggle'])) return null;
  const { buy, sell, haggle } = value;
  const repair = value.repair ?? [];
  const papers = parsePaperIds(value.papers ?? [], SHOP_LIMITS.orderPapers);
  if (!Array.isArray(buy) || !Array.isArray(sell) || !Array.isArray(repair) || !papers || buy.length + sell.length + repair.length + papers.length === 0 || buy.length + sell.length + repair.length > SHOP_LIMITS.tradeLines || !isObject(haggle)) return null;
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
    const ref = isObject(line) ? parseItemRef(line.ref) : null;
    if (!isObject(line) || !hasOnly(line, ['ref', 'condition', 'quantity']) || !ref || !quantity(line.quantity)) return null;
    if (line.condition !== undefined && (typeof line.condition !== 'string' || !STAGE_ID.test(line.condition))) return null;
    const key = haggleKey('sell', ref, line.condition as string | undefined);
    if (sold.has(key)) return null;
    sold.add(key);
    parsedSell.push({ ref, ...(line.condition !== undefined ? { condition: line.condition as string } : {}), quantity: line.quantity as number });
  }
  const parsedRepair: NonNullable<ShopOrder['repair']> = [];
  const repaired = new Set<string>();
  for (const line of repair) {
    const ref = isObject(line) ? parseItemRef(line.ref) : null;
    if (!isObject(line) || !hasOnly(line, ['ref', 'condition', 'target', 'quantity']) || !ref || !quantity(line.quantity)) return null;
    if (line.condition !== undefined && (typeof line.condition !== 'string' || !STAGE_ID.test(line.condition))) return null;
    if (typeof line.target !== 'string' || !STAGE_ID.test(line.target)) return null;
    const key = `${ref}@${line.condition ?? ''}`;
    if (repaired.has(key)) return null;
    repaired.add(key);
    parsedRepair.push({ ref, ...(line.condition !== undefined ? { condition: line.condition } : {}), target: line.target, quantity: line.quantity as number });
  }
  const parsedHaggle: Record<string, number> = {};
  for (const [stored, total] of Object.entries(haggle)) {
    const key = haggleKeyWithRevision(stored);
    if (!Number.isInteger(total) || (total as number) < -10 || (total as number) > MAX_HAGGLE_TOTAL) return null;
    const known = key.startsWith('buy:') ? stockIds.has(key.slice(4)) : sold.has(key) || papers.some((id) => paperHaggleKey(id) === key);
    if (!known) return null;
    parsedHaggle[key] = total as number;
  }
  return { buy: parsedBuy, sell: parsedSell, ...(parsedRepair.length > 0 ? { repair: parsedRepair } : {}), ...(papers.length > 0 ? { papers } : {}), haggle: parsedHaggle };
}

export function parseShopTradeRef(value: unknown): ShopTradeRef | null {
  if (!isObject(value) || !hasOnly(value, ['id', 'order']) || typeof value.id !== 'string' || !UUID.test(value.id)) return null;
  const order = parseShopOrder(value.order);
  return order ? { id: value.id.toLowerCase(), order } : null;
}
