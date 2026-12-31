/**
 * What the parts of the shops share (phase H; redesign, plan
 * documentation/20261230_plan_redesign_foundation.md): names, items, prices
 * and coins of the campaign besides the shops themselves.
 */
import { formatPurse } from '../campaign/currency/labels';
import type { IconName } from '../base/Icon';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/items';
import '../../i18n/parts/shops';
import type { CampaignKeys } from '../../lib/campaign/keys';
import type { CurrencyBook } from '../../lib/campaign/currency';
import { copperToCoins } from '../../lib/campaign/inventory';
import type { PartyMembership } from '../../lib/campaign/parties';
import { stageName, type ConditionSettings, type ConditionStage } from '../../lib/items/conditions';
import type { OpenShop } from '../../lib/shops';
import type { ItemInfo } from '../../lib/shops/order';
import type { ShopCategory } from '../../lib/shops/shop';
import type { SrdImage } from '../../lib/srd/overrides';
import type { WorldGraph } from '../../lib/world';

export type ShopLabels = TranslationDictionary['shops'];

export interface NamedOption {
  id: string;
  name: string;
}

export interface ItemLook {
  image: SrdImage | null;
  icon: IconName;
}

/** Everything list, goods, cart and editor need besides the shops */
export interface ShopContext {
  keys: CampaignKeys;
  parties: NamedOption[];
  characters: NamedOption[];
  /** None of their names could be loaded */
  namesUnread: boolean;
  memberships: PartyMembership[];
  /** Items the DM may stock: reference, label, price info */
  items: { ref: string; label: string; info: ItemInfo }[];
  itemLabel: (ref: string) => string;
  /** Its picture, or the sign of its kind; the category tells the kind of an item the reader can't open */
  lookOf: (ref: string, category?: ShopCategory) => ItemLook;
  /** The name of a campaign item the reader can open; null for others */
  campaignName: (ref: string) => string | null;
  /** The reference with today's revision, as the items to pick have it */
  currentRef: (ref: string) => string;
  /** Prices as both sides compute them: SRD as seeded, campaign items by id */
  infoOf: (ref: string) => ItemInfo | null;
  /** Whom a campaign item fits (house rule "Only for"); null when everyone can equip it */
  wearersOf: (ref: string) => string | null;
  stages: readonly ConditionStage[];
  conditions: ConditionSettings | null;
  defaultCondition: string | null;
  book: CurrencyBook;
}

/** How many columns the page has room for: list, goods and cart; goods and cart; one after the other */
export type ShopRoom = 'three' | 'two' | 'one';

/** Price label: copper as the campaign's standard coins; an amount keeps its coin on the same line */
export function priceLabel(copper: number, context: Pick<ShopContext, 'book'>, dictionary: TranslationDictionary, lang: string): string {
  if (copper === 0) return dictionary.shops.free;
  return formatPurse(copperToCoins(copper, context.book), context.book, dictionary.currencies, lang).replace(/(\d) /g, '$1\u00a0');
}

export function stageLabel(context: Pick<ShopContext, 'stages'>, dictionary: TranslationDictionary, id: string | undefined): string | null {
  const stage = id ? context.stages.find((entry) => entry.id === id) : undefined;
  return stage ? stageName(stage, dictionary.itemConditions.stages) : null;
}

/** The merchant's name, of its person in the world or as written; empty when nobody named one */
export const merchantName = ({ payload: { merchant } }: OpenShop, graph: WorldGraph | null): string => merchant.name || (merchant.worldId ? (graph?.byId.get(merchant.worldId)?.payload.title ?? '') : '');

/** Where the shop is, in one name; null without a place */
export const placeName = ({ payload }: OpenShop, graph: WorldGraph | null, unknown: string): string | null => (graph && payload.worldId ? (graph.byId.get(payload.worldId)?.payload.title ?? unknown) : null);

/** Whether every word of the search stands in the text */
export function matches(query: string, text: string): boolean {
  const lower = text.toLowerCase();
  return query
    .toLowerCase()
    .split(/\s+/)
    .every((word) => lower.includes(word));
}

/** When something was ordered or booked */
export const timeLabel = (at: string, lang: string): string => new Date(at).toLocaleString(lang, { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
