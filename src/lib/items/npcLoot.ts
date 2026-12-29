/**
 * Loot from the inventories of defeated NPCs (plan
 * 20261229_plan_npc_like_characters.md, phase 5): what they hold comes to the
 * loot unless the DM planned it already, and what is handed out leaves their
 * inventory. Whatever nobody gets stays with them.
 */
import { currencyOf, largestCoins, purseValue, splitCoinKey, takeFromPurse, type CurrencyBook, type Purse } from '../campaign/currency';
import { itemKey, piecesOf, type Holdings, type ItemChange, type TransferLine } from '../campaign/inventory';

export interface NpcHoldings extends Holdings {
  npcId: string;
}

/** The same item whatever its condition: a DM who plans a scimitar means the one the NPC carries */
const kindOf = (item: ItemChange): string => {
  const { condition: _condition, ...rest } = item;
  return itemKey(rest as ItemChange);
};

function counted(items: readonly ItemChange[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const item of items) counts.set(kindOf(item), (counts.get(kindOf(item)) ?? 0) + item.quantity);
  return counts;
}

/** What the NPCs add to the planned loot; nothing the DM entered comes a second time */
export function addedByNpcs(held: readonly NpcHoldings[], planned: TransferLine): TransferLine {
  const left = counted(planned.items);
  const items = held
    .flatMap((npc) => npc.items)
    .flatMap((item) => {
      const kind = kindOf(item);
      const covered = Math.min(item.quantity, left.get(kind) ?? 0);
      left.set(kind, (left.get(kind) ?? 0) - covered);
      return item.quantity > covered ? [piecesOf(item, item.quantity - covered)] : [];
    });
  const total: Purse = {};
  for (const npc of held) for (const [key, count] of Object.entries(npc.coins)) total[key] = (total[key] ?? 0) + count;
  const coins = Object.fromEntries(Object.entries(total).flatMap(([key, count]) => (count > (planned.coins[key] ?? 0) ? [[key, count - (planned.coins[key] ?? 0)]] : [])));
  return { coins, items };
}

/** Value of a purse by currency, in its smallest coin */
function valuesOf(purse: Purse, book: CurrencyBook): Map<string, number> {
  const ids = new Set(Object.keys(purse).flatMap((key) => splitCoinKey(key)?.currencyId ?? []));
  return new Map([...ids].flatMap((id) => {
    const currency = currencyOf(book, id);
    return currency ? [[id, purseValue(purse, currency)] as const] : [];
  }));
}

/**
 * What leaves each inventory, as negative counts. `offered` is all the loot
 * there was, `given` what is handed out of it: pieces that came from somewhere
 * else go first, so an NPC loses only what the others can't account for.
 */
export function takenFromNpcs(held: readonly NpcHoldings[], offered: TransferLine, given: TransferLine, book: CurrencyBook): (TransferLine & { npcId: string })[] {
  const all = held.flatMap((npc) => npc.items);
  const [has, there, goes] = [counted(all), counted(offered.items), counted(given.items)];
  /** Pieces the NPCs still have to give, by kind, and those of exactly the condition that was handed out */
  const due = new Map([...has].map(([kind, own]) => [kind, Math.min(own, Math.max(0, (goes.get(kind) ?? 0) - Math.max(0, (there.get(kind) ?? 0) - own)))]));
  const exact = new Map<string, number>();
  for (const item of given.items) exact.set(itemKey(item), (exact.get(itemKey(item)) ?? 0) + item.quantity);

  const pieces = held.flatMap((npc) => npc.items.map((item) => ({ npcId: npc.npcId, item, count: 0 })));
  const take = (piece: (typeof pieces)[number], most: number) => {
    const kind = kindOf(piece.item);
    const count = Math.min(piece.item.quantity - piece.count, due.get(kind) ?? 0, most);
    piece.count += count;
    due.set(kind, (due.get(kind) ?? 0) - count);
    return count;
  };
  for (const piece of pieces) {
    const key = itemKey(piece.item);
    exact.set(key, (exact.get(key) ?? 0) - take(piece, exact.get(key) ?? 0));
  }
  for (const piece of pieces) take(piece, Infinity);

  const [offeredValue, givenValue] = [valuesOf(offered.coins, book), valuesOf(given.coins, book)];
  const heldValues = held.map((npc) => valuesOf(npc.coins, book));
  const coins: Purse[] = held.map(() => ({}));
  for (const [id, value] of givenValue) {
    const currency = currencyOf(book, id);
    if (!currency) continue;
    const own = heldValues.reduce((sum, values) => sum + (values.get(id) ?? 0), 0);
    let left = Math.min(own, Math.max(0, value - Math.max(0, (offeredValue.get(id) ?? 0) - own)));
    held.forEach((npc, index) => {
      const has = heldValues[index].get(id) ?? 0;
      const part = Math.min(left, has);
      if (part <= 0) return;
      left -= part;
      const ofCurrency = Object.fromEntries(Object.entries(npc.coins).filter(([key]) => splitCoinKey(key)?.currencyId === id));
      const taken = part === has ? Object.fromEntries(Object.entries(ofCurrency).map(([key, count]) => [key, -count])) : takeFromPurse(ofCurrency, largestCoins(part, currency), book);
      coins[index] = { ...coins[index], ...(taken ?? {}) };
    });
  }

  return held.flatMap((npc, index) => {
    const items = pieces.filter((piece) => piece.npcId === npc.npcId && piece.count > 0).map(({ item, count }) => piecesOf(item, -count));
    return items.length > 0 || Object.keys(coins[index]).length > 0 ? [{ npcId: npc.npcId, coins: coins[index], items }] : [];
  });
}
