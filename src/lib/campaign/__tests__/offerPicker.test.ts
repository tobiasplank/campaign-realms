import { describe, expect, it } from 'vitest';
import { cappedOffer, countOf, hasContents, pickItems, withCoinCount, withContents, withItemCount } from '../offerPicker';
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

  it('gives a container with what lies in it, and takes that out again', () => {
    const inside: HeldItem[] = [
      { ref: 'srd:item:dagger', quantity: 5 },
      { ref: 'srd:item:arrow', quantity: 8 },
      { ref: 'srd:item:gone', quantity: 1 },
    ];
    const own = withItemCount({ coins: {}, items: [] }, items[1], 1);
    const all = withContents(own, items, inside, true);
    // Never more than held, and nothing that isn't there any more
    expect(all.items).toEqual([{ ref: 'srd:item:rope', quantity: 1 }, { ref: 'srd:item:dagger', quantity: 2 }, { ref: 'srd:item:arrow', quantity: 8 }]);
    expect(hasContents(all, items, inside)).toBe(true);
    expect(hasContents(own, items, inside)).toBe(false);
    expect(withContents(all, items, inside, false)).toEqual(own);
    // Arrows chosen besides stay
    expect(countOf(withContents(withItemCount(all, items[3], 12), items, inside, false), items[3])).toBe(4);
  });
});

describe('cappedOffer', () => {
  it('keeps what is still there and leaves out what is gone', () => {
    const held = { coins: { 'srd:gp': 4 }, items: [{ ref: 'srd:book', quantity: 1 }, { ref: 'srd:rope', quantity: 3 }] };
    expect(cappedOffer({ coins: { 'srd:gp': 9, 'srd:sp': 2 }, items: [{ ref: 'srd:book', quantity: 2 }, { ref: 'srd:rope', quantity: 1 }, { ref: 'srd:torch', quantity: 1 }] }, held)).toEqual({
      coins: { 'srd:gp': 4 },
      items: [{ ref: 'srd:book', quantity: 1 }, { ref: 'srd:rope', quantity: 1 }],
    });
  });
});
