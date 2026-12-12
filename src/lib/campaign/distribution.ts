/**
 * Shares of a distribution (phase P2c, distribution wizard). Pure
 * functions: who gets how many Experience Points, coins and items.
 *
 * Modes:
 * - each: every recipient gets the amount entered
 * - equal: the amount is split evenly; what can't be split stays with the giver
 * - percent: every recipient gets a whole percentage (together 100)
 * - individual: the giver enters every recipient's amount
 *
 * Coin shares use the largest coins of their currency (skipping coins that
 * make no change, such as electrum); the rest of each currency stays with
 * the giver. Items know each, equal and individual.
 */
import { addPurses, activeCoins, currencyOf, largestCoins, purseValue, splitCoinKey, splitPurse, type CurrencyBook, type Purse } from './currency';

export const SPLIT_MODES = ['each', 'equal', 'percent', 'individual'] as const;
export type SplitMode = (typeof SPLIT_MODES)[number];
export const ITEM_MODES = ['each', 'equal', 'individual'] as const;
export type ItemMode = (typeof ITEM_MODES)[number];

/** Percentages: whole numbers from 0 to 100 that add up to 100 */
export function percentsValid(ids: readonly string[], percents: Readonly<Record<string, number | null>>): boolean {
  const values = ids.map((id) => percents[id] ?? 0);
  return values.every((value) => Number.isInteger(value) && value >= 0 && value <= 100) && values.reduce((sum, value) => sum + value, 0) === 100;
}

/** Even percentages, the first recipients get the leftover points */
export function evenPercents(ids: readonly string[]): Record<string, number> {
  if (ids.length === 0) return {};
  const base = Math.floor(100 / ids.length);
  const extra = 100 - base * ids.length;
  return Object.fromEntries(ids.map((id, index) => [id, base + (index < extra ? 1 : 0)]));
}

export interface AmountShares {
  shares: Record<string, number>;
  /** What stays with the giver */
  remainder: number;
}

/** Experience Points (or any whole amount) per recipient */
export function shareAmount(
  total: number,
  ids: readonly string[],
  mode: SplitMode,
  percents: Readonly<Record<string, number | null>> = {},
  individual: Readonly<Record<string, number | null>> = {},
): AmountShares {
  const amount = Math.max(0, Math.floor(total));
  switch (mode) {
    case 'each':
      return { shares: Object.fromEntries(ids.map((id) => [id, amount])), remainder: 0 };
    case 'equal': {
      const each = ids.length > 0 ? Math.floor(amount / ids.length) : 0;
      return { shares: Object.fromEntries(ids.map((id) => [id, each])), remainder: amount - each * ids.length };
    }
    case 'percent': {
      const shares = Object.fromEntries(ids.map((id) => [id, Math.floor((amount * (percents[id] ?? 0)) / 100)]));
      return { shares, remainder: amount - Object.values(shares).reduce((sum, value) => sum + value, 0) };
    }
    case 'individual':
      return { shares: Object.fromEntries(ids.map((id) => [id, Math.max(0, Math.floor(individual[id] ?? 0))])), remainder: 0 };
  }
}

export interface CoinShares {
  shares: Record<string, Purse>;
  /** Value per currency (in its smallest coin) that stays with the giver */
  remainder: Record<string, number>;
}

/** Coins entered for a currency, by currency id */
function byCurrency(purse: Purse): Map<string, Purse> {
  const groups = new Map<string, Purse>();
  for (const [key, count] of Object.entries(purse)) {
    const parts = splitCoinKey(key);
    if (!parts || count <= 0) continue;
    groups.set(parts.currencyId, { ...(groups.get(parts.currencyId) ?? {}), [key]: count });
  }
  return groups;
}

/** Coins per recipient */
export function shareCoins(
  total: Purse,
  ids: readonly string[],
  mode: SplitMode,
  book: CurrencyBook,
  percents: Readonly<Record<string, number | null>> = {},
  individual: Readonly<Record<string, Purse>> = {},
): CoinShares {
  const entered = Object.fromEntries(Object.entries(total).filter(([, count]) => count > 0));
  if (mode === 'each') return { shares: Object.fromEntries(ids.map((id) => [id, entered])), remainder: {} };
  if (mode === 'individual') {
    return { shares: Object.fromEntries(ids.map((id) => [id, Object.fromEntries(Object.entries(individual[id] ?? {}).filter(([, count]) => count > 0))])), remainder: {} };
  }
  if (mode === 'equal') {
    const { share, remainder } = splitPurse(entered, ids.length, book);
    return { shares: Object.fromEntries(ids.map((id) => [id, share])), remainder };
  }
  const shares: Record<string, Purse> = Object.fromEntries(ids.map((id) => [id, {}]));
  const remainder: Record<string, number> = {};
  for (const [currencyId, coins] of byCurrency(entered)) {
    const currency = currencyOf(book, currencyId);
    if (!currency) continue;
    const value = purseValue(coins, currency);
    let given = 0;
    for (const id of ids) {
      const part = Math.floor((value * (percents[id] ?? 0)) / 100);
      const coinsOf = largestCoins(part, currency);
      given += purseValue(coinsOf, currency);
      shares[id] = addPurses(shares[id], coinsOf);
    }
    if (value - given > 0) remainder[currencyId] = value - given;
  }
  return { shares, remainder };
}

/** Quantity of one item per recipient */
export function shareItem(
  quantity: number,
  ids: readonly string[],
  mode: ItemMode,
  individual: Readonly<Record<string, number | null>> = {},
): AmountShares {
  return shareAmount(quantity, ids, mode, {}, individual);
}

/** Whether a purse holds coins of currencies the book knows, all active */
export function coinsKnown(purse: Purse, book: CurrencyBook): boolean {
  return Object.keys(purse).every((key) => {
    const parts = splitCoinKey(key);
    const currency = parts ? currencyOf(book, parts.currencyId) : undefined;
    return !!currency && activeCoins(currency).some((coin) => coin.id === parts?.coinId);
  });
}
