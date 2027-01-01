/** What a customer reads about an order that was declined */
import { describe, expect, it } from 'vitest';
import { defaultCurrencyBook, STANDARD_CURRENCY } from '../../campaign/currency';
import type { OpenedEntry } from '../../campaign/inventoryStore';
import { costsOtherwise, refusedOrder } from '../refusedOrder';
import { emptyShop, type ShopPayload } from '../shop';

const SHOP = 'shop';
const HERO = 'hero';
const NOW = Date.parse('2027-01-02T12:00:00Z');
const order = (status: string, createdAt: string, changes: { shop?: string; character?: string } = {}): OpenedEntry =>
  ({
    entry: { status, createdAt, characterId: changes.character ?? HERO, shopId: changes.shop ?? SHOP },
    change: { kind: 'shop', coins: { [`${STANDARD_CURRENCY}:gp`]: -15 }, items: [{ ref: 'srd:item:longsword', quantity: 1 }], shop: { id: changes.shop ?? SHOP, order: { buy: [{ stockId: 'line', quantity: 1 }], sell: [], haggle: {} } } },
  }) as unknown as OpenedEntry;

describe('refusedOrder', () => {
  const refused = order('declined', '2027-01-02T10:00:00Z');

  it('is the last order of this character here, as long as it is recent', () => {
    expect(refusedOrder([order('applied', '2027-01-02T09:00:00Z'), refused], HERO, SHOP, NOW)).toBe(refused);
    expect(refusedOrder([refused], HERO, SHOP, NOW + 3 * 86_400_000)).toBeNull();
    expect(refusedOrder([], HERO, SHOP, NOW)).toBeNull();
  });

  it('is over with the next order, whatever became of it', () => {
    for (const status of ['pending', 'applied', 'withdrawn']) expect(refusedOrder([refused, order(status, '2027-01-02T11:00:00Z')], HERO, SHOP, NOW)).toBeNull();
  });

  it('asks nobody about other characters and shops', () => {
    expect(refusedOrder([refused], 'other', SHOP, NOW)).toBeNull();
    expect(refusedOrder([refused, order('applied', '2027-01-02T11:00:00Z', { shop: 'other' }), order('applied', '2027-01-02T11:00:00Z', { character: 'other' })], HERO, SHOP, NOW)).toBe(refused);
  });
});

describe('costsOtherwise', () => {
  const shop = (changes: Partial<ShopPayload> = {}): ShopPayload => ({ ...emptyShop('Smithy'), stock: [{ id: 'line', ref: 'srd:item:longsword', quantity: 2 }], ...changes });
  const costs = (payload: ShopPayload, cost: number) => costsOtherwise(order('declined', ''), payload, () => ({ cost, category: 'weapon' }), { characterId: HERO, partyIds: [] }, [], defaultCurrencyBook());

  it('names the price only when nothing else is in the way', () => {
    expect(costs(shop(), 1500)).toBe(false);
    expect(costs(shop(), 2000)).toBe(true);
    expect(costs(shop({ open: false }), 2000)).toBe(false);
    expect(costs(shop({ stock: [] }), 2000)).toBe(false);
  });
});
