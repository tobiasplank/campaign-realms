/**
 * Choosing coins and items for a gift or a trade offer: search, filter by
 * kind, sort and the counts of the chosen line. Pure functions for the
 * offer picker (src/components/character/trades/OfferPicker.tsx).
 */
import { itemKey, type HeldItem, type ItemChange, type TransferLine } from './inventory';

export const ITEM_FILTERS = ['all', 'weapon', 'armor', 'gear', 'tool'] as const;
export type ItemFilter = (typeof ITEM_FILTERS)[number];
export const ITEM_SORTS = ['name', 'quantity'] as const;
export type ItemSort = (typeof ITEM_SORTS)[number];

/** Stable key of a held line: the item, its condition stage and a text item's details */
export const lineKey = itemKey;

export interface PickerQuery {
  text: string;
  filter: ItemFilter;
  sort: ItemSort;
}

/** The held lines that match, sorted; `categoryOf` gives a line's kind ('gear' for free text) */
export function pickItems(
  items: readonly HeldItem[],
  query: PickerQuery,
  labelOf: (item: HeldItem) => string,
  categoryOf: (item: HeldItem) => Exclude<ItemFilter, 'all'>,
  locale: string,
): HeldItem[] {
  const needle = query.text.trim().toLocaleLowerCase(locale);
  return items
    .filter((item) => (query.filter === 'all' || categoryOf(item) === query.filter) && (!needle || labelOf(item).toLocaleLowerCase(locale).includes(needle)))
    .sort((a, b) => (query.sort === 'quantity' && b.quantity !== a.quantity ? b.quantity - a.quantity : labelOf(a).localeCompare(labelOf(b), locale)));
}

/** The line with `count` of an item (0 removes it), never more than held */
export function withItemCount(line: TransferLine, item: HeldItem, count: number): TransferLine {
  const key = lineKey(item);
  const kept = line.items.filter((entry) => lineKey(entry) !== key);
  const quantity = Math.max(0, Math.min(Math.floor(count), item.quantity));
  if (quantity === 0) return { ...line, items: kept };
  const { quantity: _held, ...rest } = item;
  return { ...line, items: [...kept, { ...rest, quantity } as ItemChange] };
}

/** The line with `count` coins of a kind (0 removes it), never more than held */
export function withCoinCount(line: TransferLine, coin: string, count: number, held: number): TransferLine {
  const coins = { ...line.coins };
  const value = Math.max(0, Math.min(Math.floor(count), held));
  if (value === 0) delete coins[coin];
  else coins[coin] = value;
  return { ...line, coins };
}

export const countOf = (line: TransferLine, item: HeldItem): number => line.items.find((entry) => lineKey(entry) === lineKey(item))?.quantity ?? 0;

export const isEmptyOffer = (line: TransferLine) => Object.keys(line.coins).length === 0 && line.items.length === 0;

/** How many of `piece` can go along: never more than held */
const heldOf = (held: readonly HeldItem[], piece: HeldItem) => held.find((item) => lineKey(item) === lineKey(piece));

/** Whether everything that lies in a container is in the offer too */
export const hasContents = (line: TransferLine, held: readonly HeldItem[], contents: readonly HeldItem[]): boolean =>
  contents.every((piece) => countOf(line, piece) >= Math.min(piece.quantity, heldOf(held, piece)?.quantity ?? 0));

/** The line with what lies in a container, or without it; what was chosen besides stays */
export function withContents(line: TransferLine, held: readonly HeldItem[], contents: readonly HeldItem[], on: boolean): TransferLine {
  return contents.reduce((next, piece) => {
    const item = heldOf(held, piece);
    if (!item) return next;
    const count = countOf(next, item);
    return withItemCount(next, item, on ? Math.max(count, piece.quantity) : count - piece.quantity);
  }, line);
}

/** An offer without what the character no longer holds */
export function cappedOffer(offer: TransferLine, held: { coins: Record<string, number>; items: readonly HeldItem[] }): TransferLine {
  const has = new Map(held.items.map((item) => [lineKey(item), item.quantity]));
  return {
    coins: Object.fromEntries(Object.entries(offer.coins).map(([key, count]) => [key, Math.min(count, held.coins[key] ?? 0)] as const).filter(([, count]) => count > 0)),
    items: offer.items.map((item) => ({ ...item, quantity: Math.min(item.quantity, has.get(lineKey(item)) ?? 0) })).filter((item) => item.quantity > 0),
  };
}
