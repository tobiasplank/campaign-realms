import { describe, expect, it } from 'vitest';
import type { HeldItem } from '../inventory';
import { lackingIn, itemShares } from '../shareHoldings';

const held = { items: [{ ref: 'srd:longsword', quantity: 1, condition: 'good' }, { ref: 'srd:arrow', quantity: 20 }, { name: 'Old key', quantity: 1 }, { name: 'old Key', quantity: 2, note: 'from the mill' }] as HeldItem[] };

describe('itemShares', () => {
  it('counts what a holder has before and after', () => {
    expect(itemShares(held, [{ ref: 'srd:arrow', quantity: -5 }, { ref: 'srd:shield', quantity: 1 }]).map(({ before, after, amount, short }) => [before, after, amount, short])).toEqual([
      [20, 15, -5, false],
      [0, 1, 1, false],
    ]);
  });

  it('says when more would go than there is, and never counts below zero', () => {
    expect(itemShares(held, [{ ref: 'srd:arrow', quantity: -21 }])[0]).toMatchObject({ before: 20, after: 0, short: true });
    expect(itemShares(held, [{ ref: 'srd:arrow', quantity: -20 }])[0]).toMatchObject({ after: 0, short: false });
    // Two lines of the same item count together
    expect(itemShares(held, [{ ref: 'srd:arrow', quantity: -15 }, { ref: 'srd:arrow', quantity: -15 }])).toMatchObject([{ amount: -30, short: true }]);
  });

  it('keeps conditions apart and gives lines without one the default', () => {
    expect(itemShares(held, [{ ref: 'srd:longsword', quantity: -1, condition: 'worn' }], 'good')[0]).toMatchObject({ before: 0, short: true });
    expect(itemShares(held, [{ ref: 'srd:arrow', quantity: 1, condition: 'good' }], 'good')[0]).toMatchObject({ before: 20, after: 21 });
  });

  it('takes a typed name from all text items of that name', () => {
    expect(itemShares(held, [{ name: 'OLD KEY', quantity: -3 }])[0]).toMatchObject({ before: 3, after: 0, short: false });
  });

  it('knows only the change where the holdings can not be read', () => {
    expect(itemShares(null, [{ ref: 'srd:arrow', quantity: -5 }])[0]).toMatchObject({ before: null, after: null, amount: -5, short: false });
  });
});

describe('lackingIn', () => {
  const chest = { items: [{ ref: 'srd:arrow', quantity: 20 }, { name: 'Old key', quantity: 1 }, { name: 'Old key', quantity: 2, text: 'From the mill' }] as HeldItem[], coins: { 'srd:gp': 40, 'srd:sp': 9 } };

  it('says nothing as long as the chest holds what is handed out', () => {
    expect(lackingIn(chest, { coins: { 'srd:gp': 40 }, items: [{ ref: 'srd:arrow', quantity: 12 }, { ref: 'srd:arrow', quantity: 8 }] })).toEqual({ coins: {}, items: [] });
  });

  it('names coins and items beyond that, also from an empty chest', () => {
    expect(lackingIn(chest, { coins: { 'srd:gp': 150, 'srd:sp': 9 }, items: [{ ref: 'srd:arrow', quantity: 12 }, { ref: 'srd:arrow', quantity: 12 }] })).toEqual({ coins: { 'srd:gp': 110 }, items: [{ ref: 'srd:arrow', quantity: 4 }] });
    expect(lackingIn({ coins: {}, items: [] }, { coins: { 'srd:gp': 150 }, items: [{ ref: 'srd:shield', quantity: 1 }] })).toEqual({ coins: { 'srd:gp': 150 }, items: [{ ref: 'srd:shield', quantity: 1 }] });
  });

  it('keeps text items apart by what they say, and gives lines without a condition the default', () => {
    expect(lackingIn(chest, { coins: {}, items: [{ name: 'Old key', quantity: 2 }] }).items).toMatchObject([{ name: 'Old key', quantity: 1 }]);
    expect(lackingIn(chest, { coins: {}, items: [{ ref: 'srd:arrow', quantity: 20, condition: 'good' }] }, 'good').items).toEqual([]);
  });
});
