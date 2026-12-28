import { describe, expect, it } from 'vitest';
import { parseInventoryChange } from '../../campaign/inventory';
import { activeStages } from '../../items/conditions';
import { checkTrade, paperHaggleKey, paperPrice, parseShopOrder, plunderShop, priceOrder, restockShop } from '../order';
import { addPlundered, emptyShop, emptyShopSecret, parseShop, parseShopSecret, shelfPapers, shelve, SHOP_LIMITS, withoutDocuments, withoutPapers, type ShopPayload } from '../shop';

const id = (n: number) => `01900000-0000-7000-8000-${String(n).padStart(12, '0')}`;
const CHARACTER = id(1);
const PARTY = id(2);
const SHOP = id(3);
const PAPER = id(10);
const DOCUMENT = id(20);
const letter = { id: PAPER, look: { kind: 'letter' as const, cover: 'To Reeve', seal: 'blue' as const, sealed: true as const }, price: 2000 };
const shop = (change: Partial<ShopPayload> = {}): ShopPayload => ({ ...emptyShop('Reed & Rope'), papers: [letter], ...change });
const secret = { ...emptyShopSecret(SHOP), papers: { [PAPER]: DOCUMENT } };
const customer = { characterId: CHARACTER, partyIds: [PARTY] };
const stages = activeStages(null);
const order = (haggle: Record<string, number> = {}) => ({ buy: [], sell: [], papers: [PAPER], haggle });

describe('papers in the rows of a shop', () => {
  it('stand in the shop by their look and price, never with the document', () => {
    expect(parseShop(shop())).toEqual(shop());
    expect(parseShop(shop({ papers: [] }))).toEqual({ ...emptyShop('Reed & Rope') });
    for (const papers of [[{ ...letter, documentId: DOCUMENT }], [{ ...letter, title: 'x' }], [{ ...letter, price: -1 }], [{ ...letter, look: { kind: 'scroll', cover: '' } }], [letter, letter], Array.from({ length: SHOP_LIMITS.papers + 1 }, (_, n) => ({ ...letter, id: id(100 + n) })), {}])
      expect(parseShop({ ...emptyShop('Reed & Rope'), papers }), JSON.stringify(papers).slice(0, 80)).toBeNull();
  });

  it('name their document, their sale and who took them only in the secret row', () => {
    const full = {
      ...secret,
      journal: [{ id: id(30), at: '2026-12-26T10:00:00.000Z', characterId: CHARACTER, status: 'booked' as const, bought: [], sold: [], total: 2000, papers: [{ id: PAPER, documentId: DOCUMENT, price: 2000, base: 2000 }] }],
      plundered: [{ id: id(31), at: '2026-12-26T10:00:00.000Z', papers: [{ id: PAPER, documentId: DOCUMENT, to: `p:${PARTY}` }] }],
    };
    expect(parseShopSecret(full)).toEqual(full);
    for (const bad of [{ papers: { x: DOCUMENT } }, { papers: { [PAPER]: 'x' } }, { plundered: [{ ...full.plundered[0], papers: [] }] }, { plundered: [{ ...full.plundered[0], papers: [{ id: PAPER, documentId: DOCUMENT, to: 'gm' }] }] }, { journal: [{ ...full.journal[0], papers: [{ id: PAPER, documentId: DOCUMENT, price: 1 }] }] }])
      expect(parseShopSecret({ ...full, ...bad }), JSON.stringify(bad)).toBeNull();
  });

  it('count only when both rows know them', () => {
    expect(shelfPapers(shop(), secret)).toEqual([{ ...letter, documentId: DOCUMENT }]);
    expect(shelfPapers(shop(), emptyShopSecret(SHOP))).toEqual([]);
    expect(shelfPapers(emptyShop(), secret)).toEqual([]);
  });

  it('leave and come back without a trace of an empty list', () => {
    expect(withoutPapers(shop(), [PAPER])).toEqual(emptyShop('Reed & Rope'));
    expect(withoutDocuments(secret, [PAPER])).toEqual(emptyShopSecret(SHOP));
    expect(shelve(emptyShop('Reed & Rope'), emptyShopSecret(SHOP), { ...letter, documentId: DOCUMENT })).toEqual({ shop: shop(), secret });
    const full = shop({ papers: Array.from({ length: SHOP_LIMITS.papers }, (_, n) => ({ ...letter, id: id(100 + n) })) });
    expect(shelve(full, secret, { ...letter, documentId: DOCUMENT })).toBeNull();
  });

  it('keep only so many notes about plundering', () => {
    let row = emptyShopSecret(SHOP);
    for (let n = 0; n <= SHOP_LIMITS.plundered; n++) row = addPlundered(row, { id: id(200 + n), at: '2026-12-26T10:00:00.000Z', papers: [{ id: PAPER, documentId: DOCUMENT, to: `c:${CHARACTER}` }] });
    expect(row.plundered).toHaveLength(SHOP_LIMITS.plundered);
    expect(row.plundered?.[0].id).toBe(id(200 + SHOP_LIMITS.plundered));
    expect(parseShopSecret(row)).toEqual(row);
  });
});

describe('ordering a paper', () => {
  it('takes one at a time, by its id on the shelf', () => {
    expect(parseShopOrder(order())).toEqual(order());
    expect(parseShopOrder(order({ [paperHaggleKey(PAPER)]: 17 }))).toEqual(order({ [paperHaggleKey(PAPER)]: 17 }));
    for (const bad of [{ papers: [] }, { papers: [PAPER, id(11)] }, { papers: ['x'] }, { papers: PAPER }, { haggle: { [paperHaggleKey(id(11))]: 17 } }]) expect(parseShopOrder({ ...order(), ...bad }), JSON.stringify(bad)).toBeNull();
  });

  it('may cost nothing, unlike an order of nothing', () => {
    const change = { v: 2, id: id(40), characterId: CHARACTER, coins: {}, items: [], reason: '', kind: 'shop', shop: { id: SHOP, order: order() } };
    expect(parseInventoryChange(change)).toEqual(change);
    expect(parseInventoryChange({ ...change, shop: { id: SHOP, order: { buy: [{ stockId: PAPER, quantity: 1 }], sell: [], haggle: {} } } })).toBeNull();
    expect(parseInventoryChange({ ...change, kind: undefined })).toBeNull();
  });

  it('costs its own price with the factor, the adjustments of the customer and haggling', () => {
    const dear = shop({
      factor: 150,
      haggle: { enabled: true, dc: 15 },
      adjustments: [
        { id: id(50), target: { kind: 'party', id: PARTY }, percent: -10 },
        { id: id(51), target: { kind: 'category', category: 'gear' }, percent: 100 },
      ],
    });
    expect(paperPrice(dear, letter, customer)).toBe(2700);
    expect(paperPrice(dear, { price: 0 }, customer)).toBe(0);
    expect(priceOrder(dear, order({ [paperHaggleKey(PAPER)]: 15 }), () => null, customer, stages)).toMatchObject({ papers: [{ id: PAPER, price: 2565, base: 2000 }], total: 2565, problems: [] });
  });

  it('is refused when the paper left the shelf or the coins are not its price', () => {
    expect(priceOrder(emptyShop(), order(), () => null, customer, stages)).toMatchObject({ papers: [], total: 0, problems: ['paper-gone'] });
    expect(checkTrade(shop(), { cash: null }, order(), { items: [], coinValue: -2000 }, () => null, customer, stages).problems).toEqual([]);
    expect(checkTrade(shop(), { cash: null }, order(), { items: [], coinValue: 0 }, () => null, customer, stages).problems).toEqual(['price']);
  });
});

describe('papers when the stock changes', () => {
  it('stay on the shelf while the stock is filled up', () => {
    expect(restockShop(shop(), [{ ref: 'srd:item:rope', quantity: 3 }], () => id(60)).shop.papers).toEqual([letter]);
  });

  it('are named by plundering, but leave only when somebody gets them', () => {
    const lost = shop({ papers: [letter, { ...letter, id: id(11) }] });
    const result = plunderShop(lost, { ...secret, cash: 120 });
    expect(result.papers).toEqual([PAPER]);
    expect(result.shop.papers).toEqual(lost.papers);
    expect(result.secret).toEqual({ ...secret, cash: 0 });
  });
});
