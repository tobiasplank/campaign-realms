import { describe, expect, it } from 'vitest';
import { ref, srd } from '../../rules/srd521/__tests__/fixtures';
import { pickItems } from '../../encounters/lootGenerator';
import { buyPrice, checkTrade, itemInfoOf, orderItems, priceOrder, sellPrice, type ShopOrder } from '../../shops/order';
import { emptyShop, type ShopPayload } from '../../shops/shop';
import { itemFromData, itemInPieces, itemToData } from '../../campaignContent/drafts';
import { BUNDLES, handedOut, pieceCost, pieceWeight, slugOf } from '../bundles';
import { carriedWeight } from '../load';

const itemOf = (id: string) => srd.get('item', id);
const arrows = itemOf(ref('item', 'arrows'))!;
const bundled = srd.all('item').filter((entry) => entry.data.bundle);
const withData = (data: Partial<typeof arrows.data>, id: string = arrows.ref) => ({ ref: id, data: { ...arrows.data, ...data } });

describe('items sold in bundles', () => {
  it('knows weight, price and contents of every one of them', () => {
    expect(Object.fromEntries(bundled.map((entry) => [slugOf(entry), { weight: entry.data.weight, cost: entry.data.cost, ...entry.data.bundle }]))).toEqual(BUNDLES);
  });

  it('weighs a whole bundle as the SRD says, and single pieces by their share', () => {
    for (const { ref: bundle, data } of bundled) expect(carriedWeight([{ ref: bundle, quantity: data.bundle!.quantity }], itemOf, 0, undefined)).toBe(data.weight);
    expect(carriedWeight([{ ref: arrows.ref, quantity: 9 }], itemOf, 0, undefined)).toBe(0.45);
  });

  it('prices one piece in whole copper pieces, at least one', () => {
    expect(Object.fromEntries(bundled.map((entry) => [slugOf(entry), pieceCost(entry)]))).toEqual({ arrows: 5, bolts: 5, 'firearm-bullets': 30, needles: 2, 'sling-bullets': 1 });
    expect(pieceCost(itemOf(ref('item', 'longsword')))).toBe(1500);
    expect(pieceCost(null)).toBeUndefined();
  });

  it('keeps what was set by hand and what own items say', () => {
    const own = withData({}, 'campaign:0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b@3');
    expect([pieceWeight(withData({ weight: 0.1 })), pieceCost(withData({ cost: 7 }))]).toEqual([0.1, 7]);
    expect([pieceWeight(own), pieceCost(own)]).toEqual([1, 100]);
    expect(pieceCost(withData({ cost: 0 }))).toBe(0);
  });

  it('hands ammunition out as a whole bundle', () => {
    expect(handedOut(arrows)).toEqual({ pieces: 20, cost: 100 });
    expect(handedOut(withData({ cost: 7 }))).toEqual({ pieces: 20, cost: 140 });
    expect(handedOut(withData({}, 'campaign:0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b@3'))).toEqual({ pieces: 1, cost: 100 });
    const pool = [{ ref: arrows.ref, consumable: false, ...handedOut(arrows) }];
    expect(pickItems(250, pool, () => 0)).toEqual({ items: [{ ref: arrows.ref, quantity: 40 }], spentCp: 200 });
  });
});

describe('ammunition as the template of a new item', () => {
  const form = itemFromData(arrows.data, 'en');

  it('counts by the piece in an item of the campaign, with its weight and price', () => {
    const own = itemInPieces(form, 'arrows', false);
    expect(itemToData(own, 'en')).toMatchObject({ weight: 0.05, cost: 5 });
    expect(itemToData(own, 'en').bundle).toBeUndefined();
    expect(itemInPieces({ ...form, costGp: 3, weight: 2 }, 'arrows', false)).toMatchObject({ costGp: 3, weight: 2 });
    for (const entry of bundled) {
      const data = itemToData(itemInPieces(itemFromData(entry.data, 'en'), slugOf(entry)!, false), 'en');
      expect([data.weight, data.cost]).toEqual([pieceWeight(entry), pieceCost(entry)]);
    }
  });

  it('stays a bundle in a variant, also when that is chosen later', () => {
    expect(itemInPieces(form, 'arrows', true)).toBe(form);
    for (const entry of bundled) {
      const slug = slugOf(entry)!;
      const whole = itemFromData(entry.data, 'en');
      expect(itemToData(itemInPieces(itemInPieces(whole, slug, false), slug, true), 'en')).toEqual(itemToData(whole, 'en'));
    }
  });

  it('leaves every other template as it is', () => {
    const sword = itemFromData(itemOf(ref('item', 'longsword'))!.data, 'en');
    expect(itemInPieces(sword, 'longsword', false)).toBe(sword);
  });
});

describe('ammunition in a shop', () => {
  const customer = { characterId: 'c', partyIds: [] };
  const stock = { id: 's', ref: arrows.ref, quantity: 100 };
  const shop: ShopPayload = { ...emptyShop(), open: true, stock: [stock] };
  const info = itemInfoOf(arrows.data, arrows.ref);
  const infoOf = () => info;
  const order: ShopOrder = { buy: [{ stockId: 's', quantity: 20 }], sell: [], haggle: {} };

  it('sells and buys single arrows at their share', () => {
    expect(buyPrice(shop, stock, info, customer, [])).toBe(5);
    expect(sellPrice(shop, arrows.ref, undefined, info, customer, [])).toBe(2);
    expect(priceOrder(shop, order, infoOf, customer, []).total).toBe(100);
  });

  it('keeps a price the DM set for the line', () => {
    expect(buyPrice(shop, { ...stock, price: 100 }, info, customer, [])).toBe(100);
  });

  it('never books a request that was paid at the price of the bundle', () => {
    const items = orderItems(priceOrder(shop, order, infoOf, customer, []));
    expect(checkTrade(shop, { cash: null }, order, { items, coinValue: -100 }, infoOf, customer, []).problems).toEqual([]);
    expect(checkTrade(shop, { cash: null }, order, { items, coinValue: -2000 }, infoOf, customer, []).problems).toEqual(['price']);
  });
});
