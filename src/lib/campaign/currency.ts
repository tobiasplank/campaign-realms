/**
 * Currencies and coins of a campaign (phase P2c, plan 20261211 section 3).
 * Pure functions; the book is stored as campaign content of kind
 * 'currencies' (currencyStore.ts).
 *
 * - A currency is a set of coins with fixed values relative to each other,
 *   counted in its smallest coin (value 1). The standard currency follows
 *   SRD 5.2.1: 1 PP = 10 GP, 1 GP = 2 EP = 10 SP = 100 CP.
 * - Currencies exchange at a rate: one smallest unit of a currency is worth
 *   `rate.copper / rate.units` copper pieces of the standard currency. Exact
 *   integers, so no rounding drifts in.
 * - Characters hold coins one by one ("3 GP, 5 SP"), keyed by
 *   `<currencyId>:<coinId>`.
 * - Coins are archived rather than deleted, so held coins keep their name.
 */
import { isObject } from '../validate';

export const CURRENCY_VERSION = 1;
export const STANDARD_CURRENCY = 'srd';
export const STANDARD_COINS = ['cp', 'sp', 'ep', 'gp', 'pp'] as const;
export type StandardCoin = (typeof STANDARD_COINS)[number];

/** Values of the SRD coins in copper pieces */
export const STANDARD_VALUES: Record<StandardCoin, number> = { cp: 1, sp: 10, ep: 50, gp: 100, pp: 1000 };

export const CURRENCY_LIMITS = {
  currencies: 12,
  coins: 12,
  name: 40,
  abbr: 6,
  /** Highest coin value in units of the smallest coin */
  value: 1_000_000,
  rate: 1_000_000,
  /** Coins of one kind a character can hold, and the largest change */
  count: 1_000_000_000,
} as const;

/** Icons of the built-in set a coin may use (src/lib/icons/manifest.mjs) */
export const COIN_ICONS = ['coins', 'circle', 'hexagon', 'octagon', 'diamond', 'gem', 'crown', 'landmark', 'scroll-text', 'sparkle'] as const;
export type CoinIconName = (typeof COIN_ICONS)[number];

/** Built-in icon with a tone, or an encrypted image in the campaign's storage */
export type CoinIcon = { kind: 'set'; name: CoinIconName; tone: CoinTone } | { kind: 'image'; path: string; key: string };
export const COIN_TONES = ['copper', 'silver', 'electrum', 'gold', 'platinum', 'neutral'] as const;
export type CoinTone = (typeof COIN_TONES)[number];

export interface Coin {
  id: string;
  /** null: the default name of a standard coin (translated) */
  name: string | null;
  abbr: string | null;
  /** In units of the currency's smallest coin; the smallest coin has 1 */
  value: number;
  icon: CoinIcon;
  archived?: true;
  /** Never used for change or split shares (e.g. electrum); still held, given and exchanged */
  noChange?: true;
}

export interface Currency {
  id: string;
  /** null: the default name of the standard currency (translated) */
  name: string | null;
  coins: Coin[];
  /** One smallest unit is worth copper/units standard copper pieces */
  rate: { copper: number; units: number };
}

export interface CurrencyBook {
  v: typeof CURRENCY_VERSION;
  currencies: Currency[];
}

/** Coins held or changed, keyed by `<currencyId>:<coinId>` */
export type Purse = Record<string, number>;

/** Electrum is rare at the table: shares and change skip it */
export const STANDARD_NO_CHANGE: readonly StandardCoin[] = ['ep'];

const STANDARD_TONES: Record<StandardCoin, CoinTone> = { cp: 'copper', sp: 'silver', ep: 'electrum', gp: 'gold', pp: 'platinum' };

export const defaultCurrencyBook = (): CurrencyBook => ({
  v: CURRENCY_VERSION,
  currencies: [
    {
      id: STANDARD_CURRENCY,
      name: null,
      rate: { copper: 1, units: 1 },
      coins: STANDARD_COINS.map((id) => ({
        id,
        name: null,
        abbr: null,
        value: STANDARD_VALUES[id],
        icon: { kind: 'set', name: 'coins', tone: STANDARD_TONES[id] },
        ...(STANDARD_NO_CHANGE.includes(id) ? { noChange: true as const } : {}),
      })),
    },
  ],
});

export const coinKey = (currencyId: string, coinId: string) => `${currencyId}:${coinId}`;

/**
 * The change that turns `current` into `target` (DM roles set a character's
 * coins on the sheet); coins not named in `target` stay as they are.
 */
export function purseDelta(current: Purse, target: Purse): Purse {
  const delta: Purse = {};
  for (const [key, count] of Object.entries(target)) {
    const change = Math.max(0, Math.round(count)) - (current[key] ?? 0);
    if (change !== 0) delta[key] = change;
  }
  return delta;
}
export function splitCoinKey(key: string): { currencyId: string; coinId: string } | null {
  const index = key.indexOf(':');
  return index > 0 && index < key.length - 1 ? { currencyId: key.slice(0, index), coinId: key.slice(index + 1) } : null;
}

// ---------------------------------------------------------------------------
// Parsing
// ---------------------------------------------------------------------------

const ID = /^[a-z0-9-]{1,40}$/;
const isInt = (value: unknown, min: number, max: number): value is number => Number.isInteger(value) && (value as number) >= min && (value as number) <= max;
const isText = (value: unknown, max: number): value is string => typeof value === 'string' && value.trim().length > 0 && value.length <= max;
const keysOk = (record: Record<string, unknown>, required: readonly string[], optional: readonly string[] = []) =>
  required.every((key) => Object.hasOwn(record, key)) && Object.keys(record).every((key) => required.includes(key) || optional.includes(key));

function parseIcon(value: unknown): CoinIcon | null {
  if (!isObject(value)) return null;
  if (value.kind === 'set' && keysOk(value, ['kind', 'name', 'tone'])) {
    if ((COIN_ICONS as readonly unknown[]).includes(value.name) && (COIN_TONES as readonly unknown[]).includes(value.tone)) {
      return { kind: 'set', name: value.name as CoinIconName, tone: value.tone as CoinTone };
    }
  }
  if (value.kind === 'image' && keysOk(value, ['kind', 'path', 'key']) && isText(value.path, 300) && isText(value.key, 64)) {
    return { kind: 'image', path: value.path, key: value.key };
  }
  return null;
}

function parseCoin(value: unknown): Coin | null {
  if (!isObject(value) || !keysOk(value, ['id', 'name', 'abbr', 'value', 'icon'], ['archived', 'noChange'])) return null;
  const { id, name, abbr, icon, archived, noChange } = value;
  if (typeof id !== 'string' || !ID.test(id) || !isInt(value.value, 1, CURRENCY_LIMITS.value)) return null;
  if (!(name === null || isText(name, CURRENCY_LIMITS.name)) || !(abbr === null || isText(abbr, CURRENCY_LIMITS.abbr))) return null;
  if (archived !== undefined && archived !== true) return null;
  // The smallest coin always makes change
  if (noChange !== undefined && (noChange !== true || value.value === 1)) return null;
  const parsedIcon = parseIcon(icon);
  if (!parsedIcon) return null;
  return { id, name, abbr, value: value.value, icon: parsedIcon, ...(archived ? { archived: true as const } : {}), ...(noChange ? { noChange: true as const } : {}) };
}

function parseCurrency(value: unknown): Currency | null {
  if (!isObject(value) || !keysOk(value, ['id', 'name', 'coins', 'rate'])) return null;
  const { id, name, coins, rate } = value;
  if (typeof id !== 'string' || !ID.test(id) || !(name === null || isText(name, CURRENCY_LIMITS.name))) return null;
  if (!isObject(rate) || !keysOk(rate, ['copper', 'units']) || !isInt(rate.copper, 1, CURRENCY_LIMITS.rate) || !isInt(rate.units, 1, CURRENCY_LIMITS.rate)) return null;
  if (!Array.isArray(coins) || coins.length === 0 || coins.length > CURRENCY_LIMITS.coins) return null;
  const parsed = coins.map(parseCoin);
  if (parsed.some((coin) => coin === null)) return null;
  const list = parsed as Coin[];
  if (new Set(list.map((coin) => coin.id)).size !== list.length) return null;
  // Exactly one active coin of value 1 makes every amount exact
  if (!list.some((coin) => coin.value === 1 && !coin.archived)) return null;
  return { id, name, coins: list, rate: { copper: rate.copper as number, units: rate.units as number } };
}

/** Checks a decrypted book; null when anything is off */
export function parseCurrencyBook(value: unknown): CurrencyBook | null {
  if (!isObject(value) || value.v !== CURRENCY_VERSION || !keysOk(value, ['v', 'currencies'])) return null;
  const { currencies } = value;
  if (!Array.isArray(currencies) || currencies.length === 0 || currencies.length > CURRENCY_LIMITS.currencies) return null;
  const parsed = currencies.map(parseCurrency);
  if (parsed.some((currency) => currency === null)) return null;
  const list = parsed as Currency[];
  if (new Set(list.map((currency) => currency.id)).size !== list.length) return null;
  if (!list.some((currency) => currency.id === STANDARD_CURRENCY)) return null;
  return { v: CURRENCY_VERSION, currencies: list };
}

/** Checks the coins of a change or holding: known shape, whole numbers, no zeros */
export function parsePurse(value: unknown, allowNegative: boolean): Purse | null {
  if (!isObject(value) || Object.keys(value).length > CURRENCY_LIMITS.currencies * CURRENCY_LIMITS.coins) return null;
  const purse: Purse = {};
  for (const [key, count] of Object.entries(value)) {
    const parts = splitCoinKey(key);
    if (!parts || !ID.test(parts.currencyId) || !ID.test(parts.coinId)) return null;
    if (!isInt(count, allowNegative ? -CURRENCY_LIMITS.count : 0, CURRENCY_LIMITS.count) || count === 0) return null;
    purse[key] = count;
  }
  return purse;
}

// ---------------------------------------------------------------------------
// Arithmetic
// ---------------------------------------------------------------------------

export const currencyOf = (book: CurrencyBook, id: string): Currency | null => book.currencies.find((currency) => currency.id === id) ?? null;
export const activeCoins = (currency: Currency): Coin[] => currency.coins.filter((coin) => !coin.archived);
const byValueDesc = (coins: readonly Coin[]) => [...coins].sort((a, b) => b.value - a.value);

/** Total of a purse in units of the currency's smallest coin; coins of other currencies are ignored */
export function purseValue(purse: Purse, currency: Currency): number {
  let total = 0;
  for (const coin of currency.coins) total += (purse[coinKey(currency.id, coin.id)] ?? 0) * coin.value;
  return total;
}

/** The coin totals are written in: the standard gold piece, else the most valuable one; archived coins only where no other is left */
export function mainCoin(currency: Currency): Coin | null {
  const coins = activeCoins(currency).length > 0 ? activeCoins(currency) : currency.coins;
  return coins.find((coin) => coin.id === 'gp') ?? byValueDesc(coins)[0] ?? null;
}

/** Total of a purse in the main coin, as text; tiny sums keep a digit instead of reading as nothing */
export function totalText(value: number, lang: string): string {
  if (value !== 0 && Math.abs(value) < 0.01) return value.toLocaleString(lang, { maximumSignificantDigits: 1 });
  return value.toLocaleString(lang, { maximumFractionDigits: 2, minimumFractionDigits: Number.isInteger(value) ? 0 : 2 });
}

/**
 * A purse seen one currency at a time: the chosen currency (else the first
 * held one), its coins and the other currencies that are held too. Coins the
 * book doesn't know, for example while it can't be read, show with every one.
 */
export function viewPurse(coins: Purse, book: CurrencyBook, choice: string | null): { currencies: Currency[]; current: Currency | null; shown: Purse; others: Currency[] } {
  const currencyOfKey = (key: string) => {
    const parts = splitCoinKey(key);
    const currency = parts && currencyOf(book, parts.currencyId);
    return currency && currency.coins.some((coin) => coin.id === parts.coinId) ? currency : null;
  };
  const lines = Object.entries(coins).filter(([, count]) => count !== 0);
  const held = new Set(lines.map(([key]) => currencyOfKey(key)));
  const currencies = book.currencies.filter((currency) => activeCoins(currency).length > 0 || held.has(currency));
  const current = currencies.find((currency) => currency.id === choice) ?? currencies.find((currency) => held.has(currency)) ?? currencies[0] ?? null;
  return {
    currencies,
    current,
    shown: Object.fromEntries(lines.filter(([key]) => [current, null].includes(currencyOfKey(key)))),
    others: currencies.filter((currency) => currency !== current && held.has(currency)),
  };
}

/** A value split into the largest active coins of a currency, skipping coins marked `noChange` */
export function largestCoins(value: number, currency: Currency): Purse {
  const purse: Purse = {};
  let rest = Math.max(0, Math.floor(value));
  for (const coin of byValueDesc(activeCoins(currency).filter((entry) => !entry.noChange))) {
    const count = Math.floor(rest / coin.value);
    if (count > 0) {
      purse[coinKey(currency.id, coin.id)] = count;
      rest -= count * coin.value;
    }
  }
  return purse;
}

/** Adds purses; zero lines go */
export function addPurses(...purses: readonly Purse[]): Purse {
  const result: Purse = {};
  for (const purse of purses) {
    for (const [key, count] of Object.entries(purse)) {
      const next = (result[key] ?? 0) + count;
      if (next === 0) delete result[key];
      else result[key] = next;
    }
  }
  return result;
}

/**
 * The change that takes `wanted` (positive counts per coin) from `held`.
 * Coins held are taken first; what is missing is paid with other coins of
 * the same currency, smallest first, and change comes back in the largest
 * coins. Null when the currency's total value doesn't cover it.
 */
export function takeFromPurse(held: Purse, wanted: Purse, book: CurrencyBook): Purse | null {
  let change: Purse = {};
  const byCurrency = new Map<string, Purse>();
  for (const [key, count] of Object.entries(wanted)) {
    const parts = splitCoinKey(key);
    if (!parts || count <= 0) continue;
    byCurrency.set(parts.currencyId, { ...(byCurrency.get(parts.currencyId) ?? {}), [key]: count });
  }
  for (const [currencyId, want] of byCurrency) {
    const currency = currencyOf(book, currencyId);
    if (!currency) return null;
    const available: Purse = {};
    for (const coin of currency.coins) {
      const key = coinKey(currencyId, coin.id);
      if ((held[key] ?? 0) > 0) available[key] = held[key];
    }
    if (purseValue(available, currency) < purseValue(want, currency)) return null;

    const taken: Purse = {};
    let missing = 0;
    for (const coin of currency.coins) {
      const key = coinKey(currencyId, coin.id);
      const need = want[key] ?? 0;
      if (need === 0) continue;
      const direct = Math.min(need, available[key] ?? 0);
      if (direct > 0) {
        taken[key] = direct;
        available[key] -= direct;
      }
      missing += (need - direct) * coin.value;
    }
    for (const coin of [...currency.coins].sort((a, b) => a.value - b.value)) {
      if (missing <= 0) break;
      const key = coinKey(currencyId, coin.id);
      const count = Math.min(available[key] ?? 0, Math.ceil(missing / coin.value));
      if (count === 0) continue;
      taken[key] = (taken[key] ?? 0) + count;
      missing -= count * coin.value;
    }
    const back = largestCoins(-missing, currency);
    change = addPurses(change, Object.fromEntries(Object.entries(taken).map(([key, count]) => [key, -count])), back);
  }
  return change;
}

/**
 * Splits a sum evenly: each share in the largest coins of its currency.
 * What can't be split stays with whoever gives (`remainder`, per currency
 * in smallest units).
 */
export function splitPurse(total: Purse, recipients: number, book: CurrencyBook): { share: Purse; remainder: Record<string, number> } {
  let share: Purse = {};
  const remainder: Record<string, number> = {};
  if (recipients <= 0) return { share, remainder };
  for (const currency of book.currencies) {
    const value = purseValue(total, currency);
    if (value <= 0) continue;
    const each = Math.floor(value / recipients);
    share = addPurses(share, largestCoins(each, currency));
    if (value - each * recipients > 0) remainder[currency.id] = value - each * recipients;
  }
  return { share, remainder };
}

/** Whether a change only swaps coins within one currency without changing its value (players' own exchanges) */
export function isEvenExchange(change: Purse, book: CurrencyBook): boolean {
  const currencies = new Set<string>();
  for (const key of Object.keys(change)) {
    const parts = splitCoinKey(key);
    if (!parts) return false;
    currencies.add(parts.currencyId);
  }
  if (currencies.size !== 1) return false;
  const currency = currencyOf(book, [...currencies][0]);
  return currency !== null && Object.keys(change).every((key) => currency.coins.some((coin) => coinKey(currency.id, coin.id) === key)) && purseValue(change, currency) === 0;
}

/**
 * A player's own exchange within one currency: up to `count` coins of one
 * kind for as many coins of another kind as they are worth. Only the coins
 * needed are used; when they are worth more than the target, the rest comes
 * back in the largest coins. Null when the coins are unknown, the
 * same, or not worth a single target coin.
 */
export function exchangeCoins(currency: Currency, fromId: string, count: number, toId: string): Purse | null {
  const from = currency.coins.find((coin) => coin.id === fromId);
  const to = activeCoins(currency).find((coin) => coin.id === toId);
  if (!from || !to || from.id === to.id || !Number.isInteger(count) || count <= 0) return null;
  const target = Math.floor((count * from.value) / to.value);
  if (target === 0) return null;
  // Only as many coins as the target needs; what one coin too many is worth comes back
  const used = Math.ceil((target * to.value) / from.value);
  return addPurses({ [coinKey(currency.id, from.id)]: -used }, { [coinKey(currency.id, to.id)]: target }, largestCoins(used * from.value - target * to.value, currency));
}
