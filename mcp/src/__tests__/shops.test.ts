import { describe, expect, it } from 'vitest';
import { findItem, goodsLines, mergeBase, mergeStock, newShopPayload, parseGoods, parseShopArgs, withGoods, type StockItem } from '../tools/shops';
import { InputError } from '../input';
import { emptyShop, emptyShopSecret, parseShop, parseShopSecret, shelfPapers } from '../../../src/lib/shops/shop';
import type { WorldNode } from '../../../src/lib/world';

const PLACE = '01a240e4-26d7-79b3-b850-bfdd13a7bc1d';
const PERSON = '01a240e4-26d7-79b3-b850-bfdd13a7bc2e';
const ITEM = '01a240ba-49b1-7b35-aa51-8d1cce39a2ff';
const node = (id: string, title: string, type: WorldNode['payload']['type']): WorldNode => ({ id, visibility: 'party', updatedAt: '2026-12-18T10:00:00Z', payload: { v: 1, title, type, parentId: null, summary: '', wikiId: null } });
const nodes = [node(PLACE, 'Market', 'building'), node(PERSON, 'Hilda', 'person')];
const items: StockItem[] = [
  { ref: 'srd:item:longsword', names: ['longsword', 'Longsword', 'Langschwert'] },
  { ref: 'srd:item:rope', names: ['rope', 'Rope', 'Seil'] },
  { ref: `campaign:${ITEM}`, names: ['Moonlit Blade'], snapshot: { name: 'Moonlit Blade', category: 'weapon', cost: 5000 } },
];
let next = 0;
const newId = () => `01a240e4-26d7-79b3-b850-${String(++next).padStart(12, '0')}`;

describe('shop tools (plan MCP server, shops as drafts)', () => {
  it('reads goods with quantities, own prices and default stock', () => {
    expect(parseGoods({ goods: [{ item: 'Seil' }, { item: 'longsword', unlimited: true, priceGp: 12.5, base: 4 }] })).toEqual([
      { item: 'Seil', quantity: 1 },
      { item: 'longsword', quantity: null, price: 1250, base: 4 },
    ]);
    expect(() => parseGoods({ goods: [{ item: 'rope', quantity: 2, unlimited: true }] })).toThrow(InputError);
    expect(() => parseGoods({ goods: [{ item: 'rope', priceGp: -1 }] })).toThrow(InputError);
    expect(() => parseGoods({ goods: [{ item: 'rope', cash: 5 }] })).toThrow(InputError);
    expect(() => parseGoods({ goods: 'rope' })).toThrow(InputError);
  });

  it('finds SRD items by slug or name in any language and campaign items by id or name', () => {
    expect(findItem(items, 'Langschwert')?.ref).toBe('srd:item:longsword');
    expect(findItem(items, 'rope')?.ref).toBe('srd:item:rope');
    expect(findItem(items, ITEM)?.ref).toBe(`campaign:${ITEM}`);
    expect(findItem(items, 'moonlit blade')?.snapshot?.name).toBe('Moonlit Blade');
    expect(findItem(items, 'Beholder eye')).toBeNull();
  });

  it('builds stock lines with the campaign item snapshot and rejects unknown items', () => {
    const { lines, base } = goodsLines(items, [{ item: 'Moonlit Blade', quantity: 2 }, { item: 'Seil', quantity: null, base: 10 }], newId);
    expect(lines).toEqual([
      { id: expect.any(String), ref: `campaign:${ITEM}`, quantity: 2, price: 5000, name: 'Moonlit Blade', category: 'weapon' },
      { id: expect.any(String), ref: 'srd:item:rope', quantity: null },
    ]);
    expect(base).toEqual([{ ref: 'srd:item:rope', quantity: 10 }]);
    expect(() => goodsLines(items, [{ item: 'Vorpal thing', quantity: 1 }], newId)).toThrow(InputError);
  });

  it('adds pieces to goods already on offer and replaces default stock numbers', () => {
    const stock = [{ id: newId(), ref: 'srd:item:rope', quantity: 3 }, { id: newId(), ref: 'srd:item:longsword', quantity: null }];
    const merged = mergeStock(stock, [{ id: newId(), ref: 'srd:item:rope', quantity: 2 }, { id: newId(), ref: 'srd:item:longsword', quantity: 1 }, { id: newId(), ref: `campaign:${ITEM}`, quantity: 1 }]);
    expect(merged.map((line) => [line.ref, line.quantity])).toEqual([
      ['srd:item:rope', 5],
      ['srd:item:longsword', null],
      [`campaign:${ITEM}`, 1],
    ]);
    expect(stock[0].quantity).toBe(3);
    expect(mergeBase([{ ref: 'srd:item:rope', quantity: 3 }], [{ ref: 'srd:item:rope', quantity: 8 }])).toEqual([{ ref: 'srd:item:rope', quantity: 8 }]);
  });

  it('keeps the papers on the shelf when goods are added', () => {
    const paper = newId();
    const shop = { ...emptyShop('Reed & Rope'), papers: [{ id: paper, look: { kind: 'letter' as const, cover: 'To Reeve' }, price: 2000 }] };
    const secret = { ...emptyShopSecret(newId()), papers: { [paper]: newId() } };
    const next = withGoods(shop, secret, [{ id: newId(), ref: 'srd:item:rope', quantity: 2 }], [{ ref: 'srd:item:rope', quantity: 5 }], 'assisted');
    expect(next.shop.stock).toHaveLength(1);
    expect(shelfPapers(next.shop, next.secret)).toEqual(shelfPapers(shop, secret));
    expect(shelfPapers(shop, secret)).toHaveLength(1);
    expect(parseShop(next.shop)).toEqual(next.shop);
    expect(parseShopSecret(next.secret)).toEqual(next.secret);
  });

  it('creates a shop that the shop parser reads, hidden by default and marked as generated', () => {
    const args = parseShopArgs({ name: ' The Anvil ', type: 'smithy', placeId: PLACE, merchantId: PERSON, goods: [{ item: 'rope', quantity: 2 }] });
    expect(args.visibility).toBe('gm');
    const { lines } = goodsLines(items, args.goods, newId);
    const payload = newShopPayload(args, nodes, lines, 'generated');
    expect(parseShop(payload)).toEqual(payload);
    expect(payload).toMatchObject({ name: 'The Anvil', worldId: PLACE, merchant: { worldId: PERSON, name: '' }, type: 'smithy', ai: 'generated', factor: 100 });
    expect(payload.services?.repairs.length).toBeGreaterThan(0);
    expect(newShopPayload({ ...args, ai: 'translated' }, nodes, lines, 'generated').ai).toBe('translated');
  });

  it('rejects places and merchants that are not of their kind, and both merchant fields', () => {
    expect(() => newShopPayload(parseShopArgs({ name: 'x', placeId: PERSON }), nodes, [], 'generated')).toThrow(InputError);
    expect(() => newShopPayload(parseShopArgs({ name: 'x', merchantId: PLACE }), nodes, [], 'generated')).toThrow(InputError);
    expect(() => parseShopArgs({ name: 'x', merchantId: PERSON, merchantName: 'Hilda' })).toThrow(InputError);
    expect(() => parseShopArgs({ name: 'x', factor: 5 })).toThrow(InputError);
    expect(() => parseShopArgs({ name: 'x', type: 'casino' })).toThrow(InputError);
  });
});
