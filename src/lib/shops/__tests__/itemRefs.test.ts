/** Campaign goods stored without a revision, as the assistant wrote them until 2026-12-29 */
import { describe, expect, it } from 'vitest';
import { parseItem } from '../../campaign/inventory';
import { createRulesContent } from '../../rules/srd521/content';
import { contentKey, parseContentRef, withRevision } from '../../srd/content';
import { describedStock } from '../describedStock';
import { sameItems, sellPrice } from '../order';
import { emptyShop, emptyShopSecret, parseShop, parseShopSecret } from '../shop';
import { parseShopTradeRef } from '../orderShape';

const ITEM = '01a240ba-49b1-7b35-aa51-8d1cce39a2ff';
const LINE = '01a240e4-26d7-79b3-b850-000000000001';
const bare = `campaign:${ITEM}`;
const info = { cost: 700, category: 'gear', service: 'gear' } as const;

describe('campaign goods without a revision', () => {
  it('get one, everything else stays', () => {
    expect(withRevision(bare)).toBe(`${bare}@1`);
    expect(withRevision(`${bare}@4`)).toBe(`${bare}@4`);
    expect(withRevision('srd:item:rope')).toBe('srd:item:rope');
    expect(withRevision('campaign:lantern')).toBe('campaign:lantern');
    expect(contentKey(`${bare}@4`)).toBe(bare);
    expect(parseContentRef(withRevision(bare))).toEqual({ source: 'campaign', contentId: ITEM, revision: 1 });
  });

  it('are read with it in shops, orders and inventories', () => {
    const shop = parseShop({ ...emptyShop('Ferry house'), stock: [{ id: LINE, ref: bare, quantity: 2 }], adjustments: [{ id: LINE, target: { kind: 'item', ref: bare }, percent: 10 }] });
    expect(shop?.stock[0].ref).toBe(`${bare}@1`);
    expect(shop?.adjustments[0].target).toEqual({ kind: 'item', ref: `${bare}@1` });
    expect(parseItem({ ref: bare, quantity: 1 })).toEqual({ ref: `${bare}@1`, quantity: 1 });
    const trade = parseShopTradeRef({ id: LINE, order: { buy: [], sell: [{ ref: bare, quantity: 1 }], haggle: { [`sell:${bare}@`]: 15 } } });
    expect(trade?.order.sell).toEqual([{ ref: `${bare}@1`, quantity: 1 }]);
    expect(trade?.order.haggle).toEqual({ [`sell:${bare}@1@`]: 15 });
  });

  it('are the item they name once bought', () => {
    const content = createRulesContent([{ kind: 'item', ref: `${bare}@4`, name: { en: 'Ferry Lantern' }, data: { type: 'gear', cost: 700 } }]);
    const line = parseItem({ ref: bare, quantity: 1 });
    expect(line && 'ref' in line && content.get('item', line.ref)?.name).toEqual({ en: 'Ferry Lantern' });
  });

  it('keep the cash and journal of a shop whose default stock names an item both ways', () => {
    const secret = { ...emptyShopSecret(LINE), cash: 500, baseStock: [{ ref: bare, quantity: 5 }, { ref: `${bare}@1`, quantity: 3 }] };
    const parsed = parseShopSecret(secret);
    expect(parsed?.cash).toBe(500);
    expect(parsed?.baseStock).toEqual([{ ref: `${bare}@1`, quantity: 5 }]);
    expect(parseShopSecret({ ...secret, baseStock: [{ ref: bare, quantity: 5 }, { ref: bare, quantity: 3 }] })).toBeNull();
  });
});

describe('goods stocked with an older revision', () => {
  it('are the same goods for orders and prices', () => {
    expect(sameItems([{ ref: `${bare}@1`, quantity: 2 }], [{ ref: `${bare}@4`, quantity: 2 }])).toBe(true);
    expect(sameItems([{ ref: `${bare}@1`, quantity: 2 }], [{ ref: `campaign:${LINE}@1`, quantity: 2 }])).toBe(false);
    const shop = { ...emptyShop('Ferry house'), buyback: 50, stock: [{ id: LINE, ref: `${bare}@4`, quantity: 1, price: 1000 }] };
    expect(sellPrice(shop, `${bare}@1`, undefined, info, { characterId: LINE, partyIds: [] }, [])).toBe(500);
  });

  it('get back a name and price that were lost', () => {
    const lines = [{ id: LINE, ref: `${bare}@1`, quantity: 1 }, { id: ITEM, ref: 'srd:item:rope', quantity: 1 }];
    expect(describedStock(lines, () => 'Ferry Lantern', () => info)).toEqual([{ ...lines[0], name: 'Ferry Lantern', category: 'gear', price: 700 }, lines[1]]);
    expect(describedStock(lines, () => null, () => info)).toBe(lines);
    const named = [{ ...lines[0], name: 'Lantern' }];
    expect(describedStock(named, () => 'Ferry Lantern', () => info)).toBe(named);
  });
});
