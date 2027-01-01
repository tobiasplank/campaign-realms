/**
 * An order that was declined, for its customer (phase H). Why stands only in
 * the shop's journal, which DM roles read; that the prices moved since is
 * worked out here, from the order and what the shop costs now.
 */
import type { CurrencyBook } from '../campaign/currency';
import type { OpenedEntry } from '../campaign/inventoryStore';
import type { ConditionStage } from '../items/conditions';
import { checkTrade, type Customer, type ItemInfo } from './order';
import type { ShopPayload } from './shop';
import { standardValue } from './index';

/** How long a declined order is worth a word */
const RECENT_MS = 2 * 24 * 60 * 60 * 1000;

/** The last order of a character at a shop, if it was declined and is recent */
export function refusedOrder(entries: readonly OpenedEntry[], characterId: string, shopId: string, now: number): OpenedEntry | null {
  let last: OpenedEntry | null = null;
  for (const opened of entries) {
    if (opened.entry.characterId !== characterId || opened.entry.shopId !== shopId || opened.change.kind !== 'shop' || opened.change.shop?.id !== shopId) continue;
    if (!last || Date.parse(opened.entry.createdAt) > Date.parse(last.entry.createdAt)) last = opened;
  }
  return last?.entry.status === 'declined' && now - Date.parse(last.entry.createdAt) < RECENT_MS ? last : null;
}

/** Whether the same order costs something else now; other reasons to decline it say nothing about prices */
export function costsOtherwise({ change }: OpenedEntry, shop: ShopPayload, infoOf: (ref: string) => ItemInfo | null, customer: Customer, stages: readonly ConditionStage[], book: CurrencyBook): boolean {
  if (!change.shop) return false;
  const { problems } = checkTrade(shop, { cash: null }, change.shop.order, { items: change.items, coinValue: standardValue(change.coins, book) }, infoOf, customer, stages);
  return problems.length === 1 && problems[0] === 'price';
}
