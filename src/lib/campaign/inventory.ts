/**
 * Inventory ledger of a campaign (plan 20261211_plan_campaign_dashboard_modules.md,
 * section 3, phase P2c). Pure functions; storage is in inventoryStore.ts.
 *
 * Sheets are signed by their owner, so gold and items a character gains or
 * loses in play are entries of the ledger (`campaign_inventory_entries`).
 * The sheet adds them to its starting equipment. One entry holds the change
 * of one character; its `id` lets clients drop copies the server might
 * replay.
 *
 * Version 2 counts coins one by one (`Purse`, see currency.ts). Version 1
 * entries held a copper value; they still count, as the largest SRD coins
 * when given and through change when taken.
 */
import type { InventoryEntry } from '../rules/srd521/types';
import {
  STANDARD_CURRENCY,
  addPurses,
  currencyOf,
  defaultCurrencyBook,
  isEvenExchange,
  largestCoins,
  parsePurse,
  takeFromPurse,
  type CurrencyBook,
  type Purse,
} from './currency';

export const INVENTORY_VERSION = 2;

export const INVENTORY_LIMITS = {
  /** Copper pieces in one change and in a total (10 million gp) */
  coins: 1_000_000_000,
  items: 50,
  quantity: 10_000,
  name: 120,
  reason: 200,
} as const;

/** Who may create items without rules values (campaign rule `freeTextItems`) */
export const FREE_TEXT_ITEM_RULES = ['dm', 'everyone'] as const;
export type FreeTextItemRule = (typeof FREE_TEXT_ITEM_RULES)[number];

/**
 * One item of a change: a rules item (SRD or campaign content reference)
 * or free text without rules values. Negative quantities take items away.
 */
export type ItemChange = { ref: string; quantity: number } | { name: string; quantity: number };

export interface InventoryChange {
  v: typeof INVENTORY_VERSION;
  /** Unique per change; copies with the same id count once */
  id: string;
  characterId: string;
  /** Coins to add (negative to take), keyed by `<currencyId>:<coinId>` */
  coins: Purse;
  items: ItemChange[];
  reason: string;
  /** A player's own exchange of coins within one currency */
  kind?: 'exchange';
  /** Copper value of a version 1 entry (read only, never written) */
  legacyCopper?: number;
}

/** A line of the inventory after all changes */
export type HeldItem = { ref: string; quantity: number } | { name: string; quantity: number };

export interface Holdings {
  coins: Purse;
  items: HeldItem[];
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const REF = /^[a-z0-9:@._-]{1,200}$/i;
const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const isInt = (value: unknown, min: number, max: number): value is number => Number.isInteger(value) && (value as number) >= min && (value as number) <= max;

function parseItem(value: unknown): ItemChange | null {
  if (!isObject(value)) return null;
  const { ref, name, quantity } = value;
  if (!isInt(quantity, -INVENTORY_LIMITS.quantity, INVENTORY_LIMITS.quantity) || quantity === 0) return null;
  if (typeof ref === 'string' && name === undefined && REF.test(ref)) return { ref, quantity };
  if (typeof name === 'string' && ref === undefined) {
    const trimmed = name.trim();
    if (trimmed.length > 0 && trimmed.length <= INVENTORY_LIMITS.name) return { name: trimmed, quantity };
  }
  return null;
}

const V2_KEYS = ['v', 'id', 'characterId', 'coins', 'items', 'reason', 'kind'];

/** Checks a decrypted change; null when anything is off */
export function parseInventoryChange(value: unknown): InventoryChange | null {
  if (!isObject(value) || (value.v !== 1 && value.v !== INVENTORY_VERSION)) return null;
  const { id, characterId, coins, items, reason, kind } = value;
  if (typeof id !== 'string' || !UUID.test(id) || typeof characterId !== 'string' || !UUID.test(characterId)) return null;
  if (typeof reason !== 'string' || reason.length > INVENTORY_LIMITS.reason) return null;
  if (!Array.isArray(items) || items.length > INVENTORY_LIMITS.items) return null;
  const parsed = items.map(parseItem);
  if (parsed.some((item) => item === null)) return null;
  const list = parsed as ItemChange[];
  if (value.v === 1) {
    if (!isInt(coins, -INVENTORY_LIMITS.coins, INVENTORY_LIMITS.coins) || (coins === 0 && list.length === 0)) return null;
    return { v: INVENTORY_VERSION, id, characterId, coins: {}, items: list, reason, ...(coins !== 0 ? { legacyCopper: coins } : {}) };
  }
  if (!Object.keys(value).every((key) => V2_KEYS.includes(key)) || (kind !== undefined && kind !== 'exchange')) return null;
  const purse = parsePurse(coins, true);
  if (!purse || (Object.keys(purse).length === 0 && list.length === 0)) return null;
  if (kind === 'exchange' && list.length > 0) return null;
  return { v: INVENTORY_VERSION, id, characterId, coins: purse, items: list, reason, ...(kind ? { kind } : {}) };
}

/** A change as stored: version 2, without read-only fields */
export function toStoredChange(change: InventoryChange): InventoryChange {
  const { legacyCopper: _legacy, ...stored } = change;
  return stored;
}

/** Who wrote a change: DM roles change anything, owners only exchange their coins */
export type ChangeAuthor = 'dm' | 'owner';

/** Whether a change counts for its author */
export function changeAllowed(change: InventoryChange, author: ChangeAuthor, book: CurrencyBook): boolean {
  if (author === 'dm') return true;
  return change.kind === 'exchange' && change.items.length === 0 && change.legacyCopper === undefined && isEvenExchange(change.coins, book);
}

/**
 * Copper pieces as gold, silver and copper (SRD prices are in gold); other
 * coins only when the campaign archived one of those.
 */
export function copperToCoins(copper: number, book: CurrencyBook): Purse {
  const standard = currencyOf(book, STANDARD_CURRENCY) ?? defaultCurrencyBook().currencies[0];
  // Starting wealth reads as gold, silver and copper, as in the rules
  const plain = { ...standard, coins: standard.coins.filter((coin) => ['gp', 'sp', 'cp'].includes(coin.id)) };
  return plain.coins.some((coin) => coin.value === 1 && !coin.archived) ? largestCoins(copper, plain) : largestCoins(copper, standard);
}

/** Adds coins without letting any kind drop below zero */
function addClamped(held: Purse, change: Purse): Purse {
  const next: Purse = { ...held };
  for (const [key, count] of Object.entries(change)) {
    const value = Math.min(INVENTORY_LIMITS.coins, Math.max(0, (next[key] ?? 0) + count));
    if (value === 0) delete next[key];
    else next[key] = value;
  }
  return next;
}

const itemKey = (item: HeldItem | ItemChange) => ('ref' in item ? `ref:${item.ref}` : `name:${item.name.toLocaleLowerCase()}`);

/**
 * The inventory after the changes, in order: the starting equipment of the
 * sheet (its coins as the largest SRD coins) plus every change of the
 * character. Changes with the same id count once. Coins and quantities
 * never drop below zero; a line at zero goes.
 */
export function applyInventoryChanges(
  base: { items: readonly InventoryEntry[]; coins: number },
  changes: readonly InventoryChange[],
  book: CurrencyBook = defaultCurrencyBook(),
): Holdings {
  const lines = new Map<string, HeldItem>();
  for (const entry of base.items) {
    const key = `ref:${entry.item}`;
    const current = lines.get(key);
    lines.set(key, { ref: entry.item, quantity: (current?.quantity ?? 0) + entry.quantity });
  }
  let coins: Purse = copperToCoins(base.coins, book);
  const seen = new Set<string>();
  for (const change of changes) {
    if (seen.has(change.id)) continue;
    seen.add(change.id);
    const legacy = change.legacyCopper ?? 0;
    if (legacy > 0) coins = addPurses(coins, copperToCoins(legacy, book));
    if (legacy < 0) {
      const taken = takeFromPurse(coins, copperToCoins(-legacy, book), book);
      coins = taken ? addPurses(coins, taken) : Object.fromEntries(Object.entries(coins).filter(([key]) => !key.startsWith(`${STANDARD_CURRENCY}:`)));
    }
    coins = addClamped(coins, change.coins);
    for (const item of change.items) {
      const key = itemKey(item);
      const current = lines.get(key);
      const quantity = Math.max(0, (current?.quantity ?? 0) + item.quantity);
      if (quantity === 0) lines.delete(key);
      else lines.set(key, 'ref' in item ? { ref: item.ref, quantity } : { name: current && 'name' in current ? current.name : item.name, quantity });
    }
  }
  return { coins, items: [...lines.values()] };
}

/** Whether the role may create free-text items under the campaign rule */
export const mayCreateFreeText = (rule: FreeTextItemRule, isDm: boolean) => isDm || rule === 'everyone';
