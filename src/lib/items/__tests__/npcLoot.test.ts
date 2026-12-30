import { describe, expect, it } from 'vitest';
import { defaultCurrencyBook } from '../../campaign/currency';
import type { ItemChange } from '../../campaign/inventory';
import { addedByNpcs, stillWithNpcs, takenFromNpcs, type NpcHoldings } from '../npcLoot';

const book = defaultCurrencyBook();
const item = (slug: string, quantity = 1, condition?: string): ItemChange => ({ ref: `srd:item:${slug}`, quantity, ...(condition ? { condition } : {}) });
const gp = (count: number) => ({ 'srd:gp': count });
const npc = (npcId: string, items: ItemChange[], coins = {}): NpcHoldings => ({ npcId, items, coins });
const line = (items: ItemChange[] = [], coins = {}) => ({ items, coins });

describe('what NPCs add to the loot', () => {
  it('is everything they hold when nothing was planned', () => {
    const held = [npc('a', [item('scimitar', 1, 'worn'), { name: 'Letter', quantity: 1, text: 'Sealed' }], gp(10)), npc('b', [], gp(5))];
    expect(addedByNpcs(held, line())).toEqual({ items: [item('scimitar', 1, 'worn'), { name: 'Letter', quantity: 1, text: 'Sealed' }], coins: gp(15) });
  });

  it('never repeats what the DM entered, in whatever condition', () => {
    const held = [npc('a', [item('scimitar', 1, 'worn'), item('javelin', 5)], gp(10))];
    expect(addedByNpcs(held, line([item('scimitar'), item('javelin', 2)], gp(4)))).toEqual({ items: [item('javelin', 3)], coins: gp(6) });
    expect(addedByNpcs(held, line([item('scimitar', 2), item('javelin', 5)], gp(50)))).toEqual({ items: [], coins: {} });
  });
});

describe('what leaves their inventories', () => {
  const held = [npc('a', [item('scimitar', 1, 'worn'), item('shield')], gp(10)), npc('b', [item('scimitar', 1, 'good')], gp(5))];
  const all = line([item('scimitar', 1, 'worn'), item('scimitar', 1, 'good'), item('shield')], gp(15));

  it('is all of it when all is handed out', () => {
    expect(takenFromNpcs(held, all, all, book)).toEqual([
      { npcId: 'a', items: [item('scimitar', -1, 'worn'), item('shield', -1)], coins: gp(-10) },
      { npcId: 'b', items: [item('scimitar', -1, 'good')], coins: gp(-5) },
    ]);
  });

  it('is only what somebody gets; the rest stays', () => {
    expect(takenFromNpcs(held, all, line([item('scimitar', 1, 'good')]), book)).toEqual([{ npcId: 'b', items: [item('scimitar', -1, 'good')], coins: {} }]);
    expect(takenFromNpcs(held, all, line(), book)).toEqual([]);
  });

  it('comes after what other opponents left', () => {
    const goblins = line([...all.items, item('scimitar', 3, 'worn')], gp(20));
    expect(takenFromNpcs(held, goblins, line([item('scimitar', 3, 'worn')], gp(5)), book)).toEqual([]);
    expect(takenFromNpcs(held, goblins, line([item('scimitar', 4, 'worn')], gp(7)), book)).toEqual([{ npcId: 'a', items: [item('scimitar', -1, 'worn')], coins: gp(-2) }]);
  });

  it('never exceeds what they hold, and counts coins by value', () => {
    expect(takenFromNpcs(held, all, line([item('shield', 9)], { 'srd:sp': 20 }), book)).toEqual([{ npcId: 'a', items: [item('shield', -1)], coins: gp(-2) }]);
    const [first, second] = takenFromNpcs(held, all, line([], gp(999)), book);
    expect([first.coins, second.coins]).toEqual([gp(-10), gp(-5)]);
  });

  it('counts a line the DM planned as the one the NPC carries', () => {
    const planned = line([item('scimitar'), item('shield')], gp(15));
    const one = [npc('a', [item('scimitar', 1, 'worn'), item('shield')], gp(15))];
    expect(takenFromNpcs(one, planned, planned, book)).toEqual([{ npcId: 'a', items: [item('scimitar', -1, 'worn'), item('shield', -1)], coins: gp(-15) }]);
  });

  it('takes a text item by its name and details', () => {
    const letter: ItemChange = { name: 'Letter', quantity: 1, text: 'Sealed' };
    const [taken] = takenFromNpcs([npc('a', [letter])], line([letter]), line([letter]), book);
    expect(taken.items).toEqual([{ ...letter, quantity: -1 }]);
  });
});

describe('inventories that changed while the loot was shared out', () => {
  const before = [npc('a', [item('scimitar', 1, 'worn'), item('javelin', 3)], gp(20)), npc('b', [item('scimitar', 1, 'good')], gp(5))];
  const all = line([item('scimitar', 1, 'worn'), item('scimitar', 1, 'good'), item('javelin', 3)], gp(25));

  it('change nothing while they hold what they held', () => {
    expect(stillWithNpcs(before, before, all, all, book)).toEqual({ held: before, offered: all, missing: line(), left: line() });
    // What an NPC got meanwhile is no loot
    const richer = [npc('a', [...before[0].items, item('shield')], gp(90)), before[1]];
    expect(stillWithNpcs(before, richer, all, all, book)).toEqual({ held: before, offered: all, missing: line(), left: line() });
  });

  it('never hand out coins another DM took', () => {
    const now = [npc('a', before[0].items), before[1]];
    const { held, offered, missing, left } = stillWithNpcs(before, now, all, all, book);
    expect(missing).toEqual(line([], gp(20)));
    expect(left).toEqual(line([], gp(5)));
    // With five less than that it is still too much, with what is left it fits and comes from the other NPC
    expect(stillWithNpcs(before, now, all, line([], gp(10)), book).missing).toEqual(line([], gp(5)));
    expect(stillWithNpcs(before, now, all, line([], gp(5)), book).missing).toEqual(line());
    expect(takenFromNpcs(held, offered, line([], gp(5)), book)).toEqual([{ npcId: 'b', items: [], coins: gp(-5) }]);
  });

  it('never hand out items another DM took, and name them', () => {
    const now = [npc('a', [item('javelin')], gp(20)), before[1]];
    const { offered, missing, left } = stillWithNpcs(before, now, all, all, book);
    expect(missing).toEqual(line([item('scimitar', 1, 'good'), item('javelin', 2)]));
    // What is still there of the same things, so the page can say how much fits
    expect(left).toEqual(line([item('scimitar', 1, 'good'), item('javelin', 1)]));
    expect(offered.items).toEqual([item('scimitar', 1, 'good'), item('javelin', 1)]);
    expect(stillWithNpcs(before, now, all, line([item('scimitar', 1, 'good'), item('javelin')], gp(25)), book).missing).toEqual(line());
  });

  it('let what other opponents left go out all the same', () => {
    const more = line([...all.items, item('javelin', 4)], gp(35));
    const nothing = [npc('a', []), npc('b', [])];
    expect(stillWithNpcs(before, nothing, more, line([item('javelin', 4)], gp(10)), book).missing).toEqual(line());
    expect(stillWithNpcs(before, nothing, more, line([item('javelin', 5)], gp(11)), book).missing).toEqual(line([item('javelin')], gp(1)));
  });

  it('take the piece as it is now: mended, or changed into other coins', () => {
    const now = [npc('a', [item('scimitar', 1, 'good'), item('javelin', 3)], { 'srd:sp': 200 }), before[1]];
    const { held, offered, missing } = stillWithNpcs(before, now, all, all, book);
    expect(missing).toEqual(line());
    expect(takenFromNpcs(held, offered, all, book)[0]).toEqual({ npcId: 'a', items: [item('scimitar', -1, 'good'), item('javelin', -3)], coins: { 'srd:sp': -200 } });
  });

  it('count an NPC that is gone as empty', () => {
    const { missing, left } = stillWithNpcs(before, [], all, all, book);
    expect(missing).toEqual(line([item('scimitar', 2, 'good'), item('javelin', 3)], gp(25)));
    expect(left).toEqual(line());
  });
});
