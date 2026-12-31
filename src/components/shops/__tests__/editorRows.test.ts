/** What the shop's form shows of a stored shop, and what it stores again */
import { describe, expect, it } from 'vitest';
import type { OpenShop } from '../../../lib/shops';
import type { ItemInfo } from '../../../lib/shops/order';
import { emptyShop, emptyShopSecret, parseShop, type ShopPayload } from '../../../lib/shops/shop';
import { matches } from '../context';
import { adjustmentRows, newStockRow, putBack, stockRows, storedAdjustments, storedStock } from '../editorRows';

const ID = (end: number) => `0190a000-0000-7000-8000-${String(end).padStart(12, '0')}`;
const ITEM = ID(1);
const today = `campaign:${ITEM}@${ID(9)}`;
const context = {
  currentRef: (ref: string) => (ref.startsWith(`campaign:${ITEM}`) ? today : ref),
  infoOf: (ref: string): ItemInfo | null => (ref.startsWith('campaign:') ? { cost: 500, category: 'gear' } : { cost: 100, category: 'gear' }),
  itemLabel: () => 'Moon lamp',
};
const shopWith = (change: Partial<ShopPayload>, secret: object = {}): OpenShop =>
  ({ id: ID(100), visibility: 'party', payload: { ...emptyShop('Tar and Dew'), ...change }, secret: { payload: { ...emptyShopSecret(ID(100)), ...secret } } }) as never;

describe('rows of the stock', () => {
  const shop = shopWith(
    { stock: [{ id: ID(2), ref: 'srd:item:rope', quantity: 6 }, { id: ID(3), ref: `campaign:${ITEM}@${ID(8)}`, quantity: null, price: 500, name: 'Moon lamp', category: 'gear' }] },
    { baseStock: [{ ref: 'srd:item:rope', quantity: 10 }, { ref: 'srd:item:oil', quantity: 4 }] },
  );
  const rows = stockRows(shop, context);

  it('shows the default quantity, and what is sold out only as a default', () => {
    expect(rows.map(({ ref, quantity, base }) => ({ ref, quantity, base }))).toEqual([
      { ref: 'srd:item:rope', quantity: 6, base: 10 },
      { ref: today, quantity: null, base: null },
      { ref: 'srd:item:oil', quantity: 0, base: 4 },
    ]);
  });
  it('names an own price only where it differs from the item', () => expect(rows[1].priceGp).toBeNull());
  it('stores what it read, in a shape the shop accepts', () => {
    const { stock, baseStock } = storedStock(rows, shop, context);
    expect(stock[1]).toEqual({ id: ID(3), ref: today, quantity: null, price: 500, name: 'Moon lamp', category: 'gear' });
    expect(baseStock).toEqual([{ ref: 'srd:item:rope', quantity: 10 }, { ref: 'srd:item:oil', quantity: 4 }]);
    expect(parseShop({ ...shop.payload, stock })).not.toBeNull();
  });
  it('leaves out a row without an item', () => expect(storedStock([newStockRow()], null, context).stock).toEqual([]));
});

describe('rows of discounts', () => {
  it('keeps targets and reads the note from the secret row', () => {
    const adjustments: ShopPayload['adjustments'] = [
      { id: ID(4), target: { kind: 'category', category: 'gear' }, percent: -10, note: '' },
      { id: ID(5), target: { kind: 'party', id: ID(6) }, percent: 25, note: '' },
    ];
    const rows = adjustmentRows(shopWith({ adjustments }, { adjustmentNotes: { [ID(5)]: 'Shortage' } }), context);
    expect(storedAdjustments(rows)).toEqual([adjustments[0], { ...adjustments[1], note: 'Shortage' }]);
  });
  it('drops a row without a target or percent', () => expect(storedAdjustments([{ id: ID(7), kind: 'item', value: '', percent: 5, note: '' }, { id: ID(7), kind: 'category', value: 'gear', percent: 0, note: '' }])).toEqual([]));
});

describe('the search', () => {
  it('finds every word anywhere', () => expect([matches('DEW tar', 'Tar and Dew'), matches('', 'x'), matches('tar moon', 'Tar and Dew')]).toEqual([true, true, false]));
});

describe('a removed row that comes back', () => {
  const back = (list: string[], max = 5) => putBack(list, 'rope', 1, max, (entry) => entry);
  it('leaves alone what changed since', () => expect(back(['oil', 'torch', 'lamp'])).toEqual(['oil', 'rope', 'torch', 'lamp']));
  it('comes back once', () => expect(back(['oil', 'rope'])).toEqual(['oil', 'rope']));
  it('has no room in a full list', () => expect(back(['oil', 'torch'], 2)).toBeNull());
});
