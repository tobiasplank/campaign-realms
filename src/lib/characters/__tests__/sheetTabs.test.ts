import { describe, expect, it } from 'vitest';
import { hitsPerTab, SHEET_PARTS, sheetTabs, tabFromHash, tradeFromHash, tradeHash } from '../sheetTabs';

const all = sheetTabs(SHEET_PARTS);

describe('tabs of the character sheet', () => {
  it('puts features and the person into one tab, six at most', () => {
    expect(all.map((tab) => tab.id)).toEqual(['abilities', 'actions', 'spells', 'inventory', 'features', 'companions']);
    expect(all.find((tab) => tab.id === 'features')).toEqual({ id: 'features', parts: ['features', 'persona'], name: 'features' });
  });

  it('keeps the tab with the part that is left, and calls it after that part', () => {
    expect(sheetTabs(['persona', 'abilities'])).toEqual([
      { id: 'abilities', parts: ['abilities'], name: 'abilities' },
      { id: 'features', parts: ['persona'], name: 'persona' },
    ]);
    expect(sheetTabs(['features']).map((tab) => tab.name)).toEqual(['features']);
    expect(sheetTabs(['spells']).map((tab) => tab.id)).toEqual(['spells']);
  });

  it('opens the tab an address names, also an old one', () => {
    expect(tabFromHash('#inventory', all)).toBe('inventory');
    expect(tabFromHash('#persona', all)).toBe('features');
    expect(tabFromHash('#persona', sheetTabs(['abilities']))).toBeNull();
    expect(tabFromHash('#spells', sheetTabs(['abilities']))).toBeNull();
    expect(tabFromHash('', all)).toBeNull();
    expect(tabFromHash('#constructor', all)).toBeNull();
  });

  it('opens the inventory at the trade an address names, and nothing for another address', () => {
    const id = '01930000-0000-7000-8000-000000000001';
    expect(tradeFromHash(tradeHash(id))).toBe(id);
    expect(tabFromHash(tradeHash(id), all)).toBe('inventory');
    expect(tabFromHash(tradeHash(id), sheetTabs(['abilities']))).toBeNull();
    for (const other of ['', '#inventory', '#trade-', '#trade-1', `#trade-${id}x`, id]) expect(tradeFromHash(other)).toBeNull();
  });

  it('adds up the hits of the parts in a tab and leaves out parts that are not shown', () => {
    const counts = new Map([['features', 2], ['persona', 3], ['inventory', 4]]);
    expect(hitsPerTab(counts, all).get('features')).toBe(5);
    expect(hitsPerTab(counts, all).get('actions')).toBe(0);
    const some = hitsPerTab(counts, sheetTabs(['abilities', 'features']));
    expect([...some]).toEqual([['abilities', 0], ['features', 2]]);
  });
});
