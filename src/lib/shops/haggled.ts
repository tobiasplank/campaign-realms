/**
 * What a character's haggling came to in one shop, kept for the browser tab
 * (one check per item and visit; redesign of the shops): reloading the page
 * neither gives another try nor takes the result back.
 */
import { isInt, isObject } from '../validate';
import { MAX_HAGGLE_TOTAL } from './orderShape';

/** By `haggleKey`: the total of the check, or true where only the try is known (stored before totals were) */
export type Haggled = Readonly<Record<string, number | true>>;

const storageKey = (shopId: string, characterId: string) => `realm-haggle:${shopId}:${characterId}`;

/** Every key counts as tried, however little of its result can be read */
export function parseHaggled(stored: string | null): Haggled {
  try {
    const value: unknown = JSON.parse(stored ?? '{}');
    return isObject(value) ? Object.fromEntries(Object.entries(value).map(([key, total]) => [key, isInt(total, -10, MAX_HAGGLE_TOTAL) ? total : true])) : {};
  } catch {
    return {};
  }
}

/** What the customer reads about a check: on small prices the percents can be lost in rounding (`same`) */
export function haggleOutcome(shift: number, before: number, now: number): 'stays' | 'same' | 'better' | 'worse' {
  if (shift === 0) return 'stays';
  if (now === before) return 'same';
  return shift < 0 ? 'better' : 'worse';
}

/** The totals that change a price */
export const haggleTotals = (haggled: Haggled): Record<string, number> => Object.fromEntries(Object.entries(haggled).flatMap(([key, total]) => (total === true ? [] : [[key, total]])));

type Store = Pick<Storage, 'getItem' | 'setItem'>;

export function readHaggled(store: () => Store, shopId: string, characterId: string): Haggled {
  try {
    return parseHaggled(store().getItem(storageKey(shopId, characterId)));
  } catch {
    return {};
  }
}

export function storeHaggled(store: () => Store, shopId: string, characterId: string, haggled: Haggled): void {
  try {
    store().setItem(storageKey(shopId, characterId), JSON.stringify(haggled));
  } catch {
    // Private mode: the try still counts for this page
  }
}
