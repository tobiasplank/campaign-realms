/** Who counts for the items of a quest, and where they went (questHoldings.ts) */
import { describe, expect, it } from 'vitest';
import { defaultCurrencyBook } from '../../campaign/currency';
import type { InventoryChange } from '../../campaign/inventory';
import type { OpenedEntry } from '../../campaign/inventoryStore';
import { countHolders, lastSale } from '../questHoldings';

const id = (n: number) => `01900000-0000-7000-8000-${String(n).padStart(12, '0')}`;
const [ANNA, BRAM, CHEST, SHOP] = [1, 2, 3, 4].map(id);
const ref = `campaign:${id(9)}@1`;
const book = defaultCurrencyBook();

function entry(n: number, holder: { characterId: string } | { partyId: string }, quantity: number, change: Partial<InventoryChange> = {}, status = 'applied'): OpenedEntry {
  return {
    entry: { id: id(100 + n), characterId: null, partyId: null, ...holder, createdAt: `2026-12-31T10:00:${String(n).padStart(2, '0')}Z`, status, distributionId: null, authorRole: 'dm', authorIsDm: true, author: { id: id(50), signingKeys: [] } },
    change: { v: 2, id: id(200 + n), ...holder, coins: {}, items: [{ ref, quantity }], reason: '', ...change },
  } as unknown as OpenedEntry;
}

describe('who has the items of a quest', () => {
  const entries = [entry(1, { characterId: ANNA }, 2), entry(2, { partyId: CHEST }, 3)];
  const input = { entries, book, conditions: null, ids: [`party:${CHEST}`, ANNA, BRAM], characters: new Set([ANNA, BRAM]), equipment: new Map([ANNA, BRAM].map((who) => [who, { items: [], coins: 0 }])), unreadable: [] };

  it('counts characters and chests, in the order they are asked', () => {
    const { holders, unread } = countHolders(input);
    expect(holders.map(({ holder, items }) => [holder, items.reduce((sum, { quantity }) => sum + quantity, 0)])).toEqual([[`party:${CHEST}`, 3], [ANNA, 2], [BRAM, 0]]);
    expect(unread).toEqual([]);
  });

  it('names who can not be read instead of guessing a number', () => {
    const { holders, unread } = countHolders({ ...input, unreadable: [`party:${CHEST}`], equipment: new Map([[ANNA, { items: [], coins: 0 }]]) });
    expect(holders.map(({ holder }) => holder)).toEqual([ANNA]);
    expect(unread).toEqual([`party:${CHEST}`, BRAM]);
  });

  it('says which shop got the item, unless it left in another way since', () => {
    const sold = entry(3, { characterId: ANNA }, -1, { kind: 'shop', shop: { id: SHOP, order: { buy: [], sell: [], haggle: {} } } } as Partial<InventoryChange>);
    expect(lastSale([...entries, sold], ref, book, null)).toBe(SHOP);
    expect(lastSale([...entries, sold], `campaign:${id(9)}@7`, book, null)).toBe(SHOP);
    expect(lastSale([...entries, sold, entry(4, { characterId: ANNA }, -1)], ref, book, null)).toBeNull();
    expect(lastSale([...entries, { ...sold, entry: { ...sold.entry, status: 'declined' } } as OpenedEntry], ref, book, null)).toBeNull();
    expect(lastSale(entries, ref, book, null)).toBeNull();
  });
});
