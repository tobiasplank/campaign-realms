import { describe, expect, it } from 'vitest';
import { cardKind, cardRarity, DEFAULT_CARD_QUERY, filterCards, type CardFacts } from '../cards';

const card = (name: string, extra: Partial<CardFacts> = {}): CardFacts => ({ key: name, name, quantity: 1, kind: 'gear', rarity: 'mundane', weight: 0, value: 0, worn: false, ...extra });

describe('item cards', () => {
  it('sorts the rarest, heaviest or most valuable first and filters', () => {
    const cards = [card('Rope', { weight: 5 }), card('Ring of Warmth', { rarity: 'uncommon', worn: true }), card('Dagger', { kind: 'weapon', value: 200, quantity: 2 })];
    expect(filterCards(cards, { ...DEFAULT_CARD_QUERY, sort: 'rarity' }, 'en')[0].name).toBe('Ring of Warmth');
    expect(filterCards(cards, { ...DEFAULT_CARD_QUERY, sort: 'weight' }, 'en')[0].name).toBe('Rope');
    expect(filterCards(cards, { ...DEFAULT_CARD_QUERY, sort: 'value' }, 'en')[0].name).toBe('Dagger');
    expect(filterCards(cards, { ...DEFAULT_CARD_QUERY, kind: 'weapon' }, 'en').map((c) => c.name)).toEqual(['Dagger']);
    expect(filterCards(cards, { ...DEFAULT_CARD_QUERY, state: 'worn' }, 'en').map((c) => c.name)).toEqual(['Ring of Warmth']);
    expect(filterCards(cards, { ...DEFAULT_CARD_QUERY, text: 'ro' }, 'en').map((c) => c.name)).toEqual(['Rope']);
  });

  it('marks consumables and mundane items', () => {
    expect(cardKind('srd:item:potion-of-healing', {})).toBe('consumable');
    expect(cardKind('srd:item:robe', {})).toBe('clothing');
    expect(cardKind('srd:item:dagger', { weapon: { category: 'simple', range: 'melee', damage: { dice: '1d4', type: 'piercing' }, properties: [], mastery: 'nick' } })).toBe('weapon');
    expect(cardRarity({})).toBe('mundane');
  });
});
