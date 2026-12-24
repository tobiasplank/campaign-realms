/**
 * Item cards of the inventory tab: kind, rarity and the filters and sorts
 * of the card list. Pure functions; the cards are in
 * src/components/character/sheet/ItemCards.tsx.
 */
import { ITEM_RARITIES, type ItemData, type ItemRarity } from '../srd/schema';
import { ITEM_CATEGORIES, itemCategory, type ItemCategory } from './use';

/** Rules items by their kind, and text items: only a name, no values (plan 06) */
export const CARD_KINDS = [...ITEM_CATEGORIES, 'text'] as const;
export type CardKind = ItemCategory | 'text';
/** Mundane items (every SRD item) rank below common magic items */
export type CardRarity = 'mundane' | ItemRarity;
export const CARD_RARITIES: readonly CardRarity[] = ['mundane', ...ITEM_RARITIES];
export const CARD_SORTS = ['name', 'rarity', 'quantity', 'weight', 'value'] as const;
export type CardSort = (typeof CARD_SORTS)[number];
export const CARD_STATES = ['all', 'worn', 'carried'] as const;
export type CardState = (typeof CARD_STATES)[number];

/** What a card shows and what the list filters and sorts by */
export interface CardFacts {
  key: string;
  name: string;
  quantity: number;
  kind: CardKind;
  rarity: CardRarity;
  /** Weight of one, in pounds; 0 when unknown */
  weight: number;
  /** Price of one in copper; 0 when unknown */
  value: number;
  worn: boolean;
}

export const cardKind = (ref: string | null, data: ItemData | undefined): CardKind => (data ? itemCategory({ ...(ref ? { ref } : {}), data }) : 'gear');

export const cardRarity = (data: ItemData | undefined): CardRarity => data?.magic?.rarity ?? 'mundane';

export interface CardQuery {
  text: string;
  kind: CardKind | 'all';
  rarity: CardRarity | 'all';
  state: CardState;
  sort: CardSort;
}

export const DEFAULT_CARD_QUERY: CardQuery = { text: '', kind: 'all', rarity: 'all', state: 'all', sort: 'name' };

const rank = (rarity: CardRarity) => CARD_RARITIES.indexOf(rarity);

/** The cards that match, sorted; rarity, quantity, weight and value sort the largest first */
export function filterCards<T extends CardFacts>(cards: readonly T[], query: CardQuery, locale: string): T[] {
  const needle = query.text.trim().toLocaleLowerCase(locale);
  const byName = (a: T, b: T) => a.name.localeCompare(b.name, locale);
  const measure: Record<CardSort, (card: T) => number> = {
    name: () => 0,
    rarity: (card) => rank(card.rarity),
    quantity: (card) => card.quantity,
    weight: (card) => card.weight * card.quantity,
    value: (card) => card.value * card.quantity,
  };
  return cards
    .filter(
      (card) =>
        (query.kind === 'all' || card.kind === query.kind) &&
        (query.rarity === 'all' || card.rarity === query.rarity) &&
        (query.state === 'all' || (query.state === 'worn') === card.worn) &&
        (!needle || card.name.toLocaleLowerCase(locale).includes(needle)),
    )
    .sort((a, b) => measure[query.sort](b) - measure[query.sort](a) || byName(a, b));
}
