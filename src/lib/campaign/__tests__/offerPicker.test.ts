import { describe, expect, it } from 'vitest';
import { pickItems, withCoinCount, withItemCount, countOf } from '../offerPicker';
import type { HeldItem } from '../inventory';

const items: HeldItem[] = [
  { ref: 'srd:item:dagger', quantity: 2 },
  { ref: 'srd:item:rope', quantity: 1 },
  { name: 'Silver locket', quantity: 1 },
  { ref: 'srd:item:arrow', quantity: 20 },
];
const label = (item: HeldItem) => ('ref' in item ? item.ref.split(':')[2] : item.name);
const category = (item: HeldItem) => ('ref' in item && (item.ref.endsWith('dagger') || item.ref.endsWith('arrow')) ? 'weapon' : 'gear') as 'weapon' | 'gear';

describe('offer picker', () => {
  it('searches, filters and sorts', () => {
    expect(pickItems(items, { text: '', filter: 'weapon', sort: 'name' }, label, category, 'en').map(label)).toEqual(['arrow', 'dagger']);
    expect(pickItems(items, { text: 'lo', filter: 'all', sort: 'name' }, label, category, 'en').map(label)).toEqual(['Silver locket']);
    expect(pickItems(items, { text: '', filter: 'all', sort: 'quantity' }, label, category, 'en').map(label)[0]).toBe('arrow');
  });

  it('keeps counts within what is held', () => {
    let line = withItemCount({ coins: {}, items: [] }, items[0], 5);
    expect(countOf(line, items[0])).toBe(2);
    line = withItemCount(line, items[0], 0);
    expect(line.items).toEqual([]);
    expect(withCoinCount({ coins: {}, items: [] }, 'srd:gp', 30, 12).coins).toEqual({ 'srd:gp': 12 });
  });
});
