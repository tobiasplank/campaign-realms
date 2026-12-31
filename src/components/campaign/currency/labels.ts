/**
 * Display names of currencies and coins: own names as the DM wrote them,
 * the standard ones translated.
 */
import type { TranslationDictionary } from '../../../i18n/en';
import {
  STANDARD_COINS,
  STANDARD_CURRENCY,
  activeCoins,
  currencyOf,
  splitCoinKey,
  type Coin,
  type Currency,
  type CurrencyBook,
  type Purse,
  type StandardCoin,
} from '../../../lib/campaign/currency';

type Labels = TranslationDictionary['currencies'];

const standardCoin = (currency: Currency, coin: Coin): StandardCoin | null =>
  currency.id === STANDARD_CURRENCY && (STANDARD_COINS as readonly string[]).includes(coin.id) ? (coin.id as StandardCoin) : null;

export function coinName(currency: Currency, coin: Coin, t: Labels): string {
  if (coin.name) return coin.name;
  const standard = standardCoin(currency, coin);
  return standard ? t.coins[standard].name : t.unnamedCoin;
}

const METALS = { cp: 'copper', sp: 'silver', ep: 'electrum', gp: 'gold', pp: 'platinum' } as const satisfies Record<StandardCoin, keyof Labels['tones']>;

/** The word below a number of coins: "68, Gold"; own coins keep the name the DM gave them */
export function coinMetal(currency: Currency, coin: Coin, t: Labels): string {
  const standard = coin.name ? null : standardCoin(currency, coin);
  return standard ? t.tones[METALS[standard]] : coinName(currency, coin, t);
}

export function coinAbbr(currency: Currency, coin: Coin, t: Labels): string {
  if (coin.abbr) return coin.abbr;
  const standard = standardCoin(currency, coin);
  return standard ? t.coins[standard].abbr : coinName(currency, coin, t);
}

export const currencyName = (currency: Currency, t: Labels): string =>
  currency.name || (currency.id === STANDARD_CURRENCY ? t.standardName : t.unnamedCurrency);

export const smallestCoin = (currency: Currency): Coin | undefined => activeCoins(currency).find((coin) => coin.value === 1) ?? currency.coins.find((coin) => coin.value === 1);

/** A coin of a purse key, or null when the book doesn't know it */
export function resolveCoin(book: CurrencyBook, key: string): { currency: Currency; coin: Coin } | null {
  const parts = splitCoinKey(key);
  const currency = parts ? currencyOf(book, parts.currencyId) : null;
  const coin = currency?.coins.find((entry) => entry.id === parts?.coinId);
  return currency && coin ? { currency, coin } : null;
}

/** Lines of a purse, largest coins first per currency, in the book's order */
export function purseLines(purse: Purse, book: CurrencyBook): { key: string; count: number; currency: Currency | null; coin: Coin | null }[] {
  const order = new Map<string, number>();
  book.currencies.forEach((currency, currencyIndex) =>
    [...currency.coins].sort((a, b) => b.value - a.value).forEach((coin, coinIndex) => order.set(`${currency.id}:${coin.id}`, currencyIndex * 100 + coinIndex)),
  );
  return Object.entries(purse)
    .filter(([, count]) => count !== 0)
    .map(([key, count]) => ({ key, count, ...(resolveCoin(book, key) ?? { currency: null, coin: null }) }))
    .sort((a, b) => (order.get(a.key) ?? 1e9) - (order.get(b.key) ?? 1e9));
}

/** "3 GP, 5 SP" */
export function formatPurse(purse: Purse, book: CurrencyBook, t: Labels, lang: string): string {
  return purseLines(purse, book)
    .map((line) => `${line.count.toLocaleString(lang)} ${line.currency && line.coin ? coinAbbr(line.currency, line.coin, t) : t.unknownCoin}`)
    .join(', ');
}
