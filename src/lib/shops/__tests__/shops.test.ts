import { describe, expect, it } from 'vitest';
import { STANDARD_STAGES } from '../../items/conditions';
import { changeAllowed, parseInventoryChange } from '../../campaign/inventory';
import { defaultCurrencyBook } from '../../campaign/currency';
import { needsDmDecision } from '../index';
import { addJournalEvent, emptyShop, emptyShopSecret, parseShop, parseShopSecret, SHOP_LIMITS, splitAdjustmentNotes, type ShopEvent, type ShopPayload } from '../shop';
import {
  restockShop,
  bookCash,
  bookStock,
  buyPrice,
  checkTrade,
  customerAdjustment,
  haggleKey,
  haggleShift,
  itemAdjustment,
  orderItems,
  parseShopOrder,
  priceOrder,
  sellPrice,
  type ItemInfo,
  type ShopOrder,
} from '../order';

const LINE = '01900000-0000-7000-8000-000000000001';
const LINE2 = '01900000-0000-7000-8000-000000000002';
const CHARACTER = '01900000-0000-7000-8000-0000000000c1';
const PARTY = '01900000-0000-7000-8000-0000000000a1';
const SHOP = '01900000-0000-7000-8000-0000000000f1';
const ADJ = '01900000-0000-7000-8000-0000000000d1';

const infos: Record<string, ItemInfo> = {
  'srd:item:longsword': { cost: 1500, category: 'weapon' },
  'srd:item:rope': { cost: 100, category: 'gear' },
  'srd:item:pebble': { cost: null, category: 'gear' },
};
const infoOf = (ref: string) => infos[ref] ?? null;
const customer = { characterId: CHARACTER, partyIds: [PARTY] };

function shop(change: Partial<ShopPayload> = {}): ShopPayload {
  return {
    ...emptyShop('Smithy'),
    stock: [
      { id: LINE, ref: 'srd:item:longsword', quantity: 2 },
      { id: LINE2, ref: 'srd:item:rope', quantity: null },
    ],
    ...change,
  };
}

describe('shop payloads', () => {
  it('parses a full shop and rejects unknown keys', () => {
    const payload = shop({
      worldId: CHARACTER,
      adjustments: [{ id: ADJ, target: { kind: 'category', category: 'weapon' }, percent: -10, note: 'Guild' }],
      haggle: { enabled: true, dc: 15 },
      audience: `p:${PARTY}`,
    });
    expect(parseShop(payload)).toEqual(payload);
    expect(parseShop({ ...payload, extra: 1 })).toBeNull();
    expect(parseShop({ ...payload, factor: 5 })).toBeNull();
    expect(parseShop({ ...payload, stock: [{ id: LINE, ref: 'srd:item:rope', quantity: -1 }] })).toBeNull();
  });

  it('keeps reasons of price adjustments in the secret row; old shops with reasons still parse', () => {
    const adjustments = [
      { id: ADJ, target: { kind: 'character' as const, id: CHARACTER }, percent: 20, note: 'Bad blood' },
      { id: LINE2, target: { kind: 'party' as const, id: PARTY }, percent: -5 },
    ];
    const split = splitAdjustmentNotes(adjustments);
    expect(split.adjustments.every((entry) => !('note' in entry))).toBe(true);
    expect(split.notes).toEqual({ [ADJ]: 'Bad blood' });
    expect(parseShop(shop({ adjustments: split.adjustments }))?.adjustments).toEqual(split.adjustments);
    expect(parseShop(shop({ adjustments }))?.adjustments[0].note).toBe('Bad blood');
    const secret = { ...emptyShopSecret(SHOP), adjustmentNotes: split.notes };
    expect(parseShopSecret(secret)).toEqual(secret);
    expect(parseShopSecret({ ...secret, adjustmentNotes: { nope: 'x' } })).toBeNull();
    expect(parseShopSecret({ ...secret, adjustmentNotes: { [ADJ]: 'x'.repeat(SHOP_LIMITS.note + 1) } })).toBeNull();
  });

  it('keeps the snapshot of campaign items', () => {
    const payload = shop({ stock: [{ id: LINE, ref: 'campaign:abc@2', quantity: 1, price: 250, name: 'Moonblade', category: 'magic' }] });
    expect(parseShop(payload)?.stock[0]).toEqual({ id: LINE, ref: 'campaign:abc@2', quantity: 1, price: 250, name: 'Moonblade', category: 'magic' });
  });

  it('parses the secret row and caps the journal', () => {
    const secret = emptyShopSecret(SHOP);
    expect(parseShopSecret({ ...secret, cash: 500 })).toEqual({ ...secret, cash: 500 });
    let next = secret;
    for (let i = 0; i < SHOP_LIMITS.journal + 5; i++) {
      const id = `01900000-0000-7000-8000-${String(i).padStart(12, '0')}`;
      const event: ShopEvent = { id, at: '2026-12-12T10:00:00.000Z', characterId: CHARACTER, status: 'booked', bought: [], sold: [], total: 0 };
      next = addJournalEvent(next, event);
    }
    expect(next.journal).toHaveLength(SHOP_LIMITS.journal);
    expect(parseShopSecret(next)).not.toBeNull();
  });
});

describe('prices', () => {
  it('applies factor, adjustments and condition to purchases', () => {
    const payload = shop({
      factor: 120,
      adjustments: [
        { id: ADJ, target: { kind: 'category', category: 'weapon' }, percent: -10, note: '' },
        { id: LINE2, target: { kind: 'party', id: PARTY }, percent: 25, note: '' },
      ],
    });
    expect(itemAdjustment(payload, 'srd:item:longsword', 'weapon')).toBe(-10);
    expect(customerAdjustment(payload, customer)).toBe(25);
    // 1500 x 1.2 x 0.9 x 1.25 = 2025
    expect(buyPrice(payload, payload.stock[0], infoOf('srd:item:longsword'), customer, [])).toBe(2025);
    const worn = { ...payload.stock[0], condition: 'worn' };
    const stage = STANDARD_STAGES.find((entry) => entry.id === 'worn')!;
    expect(buyPrice(payload, worn, infoOf('srd:item:longsword'), customer, STANDARD_STAGES)).toBe(Math.round(2025 * (stage.value / 100)));
  });

  it('uses the line price before the item price and refuses items without a price', () => {
    const payload = shop({ stock: [{ id: LINE, ref: 'srd:item:pebble', quantity: 1 }, { id: LINE2, ref: 'srd:item:pebble', quantity: 1, price: 7 }] });
    expect(buyPrice(payload, payload.stock[0], infoOf('srd:item:pebble'), customer, [])).toBeNull();
    expect(buyPrice(payload, payload.stock[1], infoOf('srd:item:pebble'), customer, [])).toBe(7);
  });

  it('buys at the buyback share, worse for customers with a surcharge', () => {
    const payload = shop();
    // 1500 x 0.5
    expect(sellPrice(payload, 'srd:item:longsword', undefined, infoOf('srd:item:longsword'), customer, [])).toBe(750);
    const grumpy = shop({ adjustments: [{ id: ADJ, target: { kind: 'character', id: CHARACTER }, percent: 20, note: '' }] });
    expect(sellPrice(grumpy, 'srd:item:longsword', undefined, infoOf('srd:item:longsword'), customer, [])).toBe(600);
    expect(sellPrice(shop({ buyback: 0 }), 'srd:item:longsword', undefined, infoOf('srd:item:longsword'), customer, [])).toBeNull();
  });

  it('shifts prices by haggling', () => {
    expect(haggleShift(15, 15)).toBe(-5);
    expect(haggleShift(20, 15)).toBe(-10);
    expect(haggleShift(40, 15)).toBe(-20);
    expect(haggleShift(12, 15)).toBe(0);
    expect(haggleShift(10, 15)).toBe(10);
  });
});

describe('orders', () => {
  const order: ShopOrder = { buy: [{ stockId: LINE, quantity: 1 }], sell: [{ ref: 'srd:item:rope', quantity: 2 }], haggle: {} };

  it('parses orders strictly', () => {
    expect(parseShopOrder(order)).toEqual(order);
    expect(parseShopOrder({ ...order, haggle: { [haggleKey('buy', LINE)]: 18 } })).not.toBeNull();
    expect(parseShopOrder({ ...order, haggle: { [haggleKey('buy', LINE2)]: 18 } })).toBeNull();
    expect(parseShopOrder({ ...order, haggle: { [haggleKey('buy', LINE)]: 99 } })).toBeNull();
    expect(parseShopOrder({ buy: [], sell: [], haggle: {} })).toBeNull();
  });

  it('prices an order and lists the items it moves', () => {
    const priced = priceOrder(shop(), order, infoOf, customer, []);
    expect(priced.total).toBe(1500 - 2 * 50);
    expect(priced.problems).toEqual([]);
    expect(orderItems(priced)).toEqual([
      { ref: 'srd:item:longsword', quantity: 1 },
      { ref: 'srd:item:rope', quantity: -2 },
    ]);
  });

  it('reports stock, closed shops and haggling when off', () => {
    const tooMany = priceOrder(shop(), { buy: [{ stockId: LINE, quantity: 3 }], sell: [], haggle: {} }, infoOf, customer, []);
    expect(tooMany.problems).toContain('out-of-stock');
    expect(priceOrder(shop({ open: false }), order, infoOf, customer, []).problems).toContain('closed');
    expect(priceOrder(shop(), { ...order, haggle: { [haggleKey('buy', LINE)]: 20 } }, infoOf, customer, []).problems).toContain('haggle');
  });

  it('checks coins, items and cash like the DM browser', () => {
    const payload = shop();
    const priced = priceOrder(payload, order, infoOf, customer, []);
    const items = orderItems(priced);
    expect(checkTrade(payload, { cash: null }, order, { items, coinValue: -priced.total }, infoOf, customer, []).problems).toEqual([]);
    expect(checkTrade(payload, { cash: null }, order, { items, coinValue: -priced.total + 1 }, infoOf, customer, []).problems).toContain('price');
    expect(checkTrade(payload, { cash: null }, order, { items: [{ ref: 'srd:item:longsword', quantity: 2 }], coinValue: -priced.total }, infoOf, customer, []).problems).toContain('invalid');
    const sale: ShopOrder = { buy: [], sell: [{ ref: 'srd:item:longsword', quantity: 1 }], haggle: {} };
    const sold = priceOrder(payload, sale, infoOf, customer, []);
    expect(checkTrade(payload, { cash: 100 }, sale, { items: orderItems(sold), coinValue: -sold.total }, infoOf, customer, []).problems).toContain('cash');
  });

  it('books and restores stock and cash', () => {
    const payload = shop();
    const priced = priceOrder(payload, order, infoOf, customer, []);
    const booked = bookStock(payload, priced.bought);
    expect(booked.stock[0].quantity).toBe(1);
    expect(booked.stock[1].quantity).toBeNull();
    expect(bookStock(booked, priced.bought, -1).stock[0].quantity).toBe(2);
    expect(bookCash(100, 1400)).toBe(1500);
    expect(bookCash(1500, 1400, -1)).toBe(100);
    expect(bookCash(null, 5)).toBeNull();
  });
});

describe('ledger entries of kind shop', () => {
  const base = {
    v: 2,
    id: '01900000-0000-7000-8000-0000000000e1',
    characterId: CHARACTER,
    coins: { 'srd:gp': -15 },
    items: [{ ref: 'srd:item:longsword', quantity: 1 }],
    reason: '',
    kind: 'shop',
    shop: { id: SHOP, order: { buy: [{ stockId: LINE, quantity: 1 }], sell: [], haggle: {} } },
  };

  it('needs the shop part and a character', () => {
    const change = parseInventoryChange(base);
    expect(change?.shop?.id).toBe(SHOP);
    expect(parseInventoryChange({ ...base, shop: undefined })).toBeNull();
    expect(parseInventoryChange({ ...base, kind: 'condition' })).toBeNull();
  });

  it('counts only for owners (once a DM role booked it)', () => {
    const change = parseInventoryChange(base)!;
    expect(changeAllowed(change, 'owner', defaultCurrencyBook())).toBe(true);
    expect(changeAllowed(change, 'leader', defaultCurrencyBook())).toBe(false);
  });
});

describe('restock (phase H2)', () => {
  const longsword = 'srd:longsword';
  const make = (stock: ShopPayload['stock']): ShopPayload => ({ ...emptyShop('Anvil'), stock });
  let next = 0;
  const newId = () => `00000000-0000-4000-8000-${String(++next).padStart(12, '0')}`;

  it('raises lines below the default and leaves others alone', () => {
    const shop = make([
      { id: newId(), ref: longsword, quantity: 1 },
      { id: newId(), ref: 'srd:dagger', quantity: 9 },
      { id: newId(), ref: 'srd:rope', quantity: null },
    ]);
    const result = restockShop(shop, [{ ref: longsword, quantity: 4 }, { ref: 'srd:dagger', quantity: 5 }, { ref: 'srd:rope', quantity: 2 }], newId);
    expect(result.changed).toBe(1);
    expect(result.shop.stock.map((line) => line.quantity)).toEqual([4, 9, null]);
  });

  it('creates missing lines, matched by item and condition', () => {
    const shop = make([{ id: newId(), ref: longsword, quantity: 2, condition: 'worn' }]);
    const result = restockShop(shop, [{ ref: longsword, quantity: 3, price: 1200 }], newId);
    expect(result.changed).toBe(1);
    expect(result.shop.stock).toHaveLength(2);
    expect(result.shop.stock[1]).toMatchObject({ ref: longsword, quantity: 3, price: 1200 });
    expect(result.shop.stock[1].condition).toBeUndefined();
  });

  it('keeps the default stock in the secret row through the parser', () => {
    const secret = { ...emptyShopSecret('00000000-0000-4000-8000-000000000001'), baseStock: [{ ref: longsword, quantity: 3 }] };
    expect(parseShopSecret(JSON.parse(JSON.stringify(secret)))?.baseStock).toEqual([{ ref: longsword, quantity: 3 }]);
    expect(parseShopSecret({ ...secret, baseStock: [{ ref: longsword, quantity: null }] })).toBeNull();
    expect(parseShopSecret({ ...secret, baseStock: [{ ref: longsword, quantity: 1 }, { ref: longsword, quantity: 2 }] })).toBeNull();
  });
});

describe('shop requests a DM decides (audit WP-05)', () => {
  it('keeps the new decline reasons in the journal', () => {
    const secret = emptyShopSecret(SHOP);
    for (const reason of ['not-held', 'dm-declined'] as const) {
      const event: ShopEvent = { id: LINE, at: '2026-12-14T10:00:00.000Z', characterId: CHARACTER, status: 'declined', bought: [], sold: [], total: 0, reason };
      expect(parseShopSecret(addJournalEvent(secret, event))?.journal[0].reason).toBe(reason);
    }
  });

  it('leaves haggled orders to a DM role', () => {
    const request = (haggle: Record<string, number>) => ({ change: { shop: { id: SHOP, order: { buy: [{ stockId: LINE, quantity: 1 }], sell: [], haggle } } } }) as never;
    expect(needsDmDecision(request({}))).toBe(false);
    expect(needsDmDecision(request({ [`buy:${LINE}`]: 18 }))).toBe(true);
  });
});
