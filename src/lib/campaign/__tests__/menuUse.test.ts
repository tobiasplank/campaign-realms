import { describe, expect, it } from 'vitest';
import type { RibbonArea } from '../modules';
import { countOpening, parseMenuUse, reorder, type MenuUse } from '../menuUse';

const ORDER: RibbonArea[] = ['overview', 'encounters', 'maps', 'quests', 'logs'];
const open = (use: MenuUse, area: RibbonArea, times: number, key = 'abc:dm') => {
  let result = use;
  for (let index = 0; index < times; index += 1) result = countOpening(result, key, area, ORDER);
  return result;
};
const empty: MenuUse = { owner: 'me', campaigns: {} };

describe('order of the bar', () => {
  it('moves an area forward only when it is used clearly more often', () => {
    expect(reorder(ORDER, { logs: 2 })).toEqual(ORDER);
    expect(reorder(ORDER, { logs: 3 })).toEqual(['overview', 'logs', 'encounters', 'maps', 'quests']);
    expect(reorder(ORDER, { encounters: 10, maps: 12 })).toEqual(ORDER);
    expect(reorder(ORDER, { encounters: 10, maps: 18 })).toEqual(['overview', 'maps', 'encounters', 'quests', 'logs']);
  });

  it('keeps the overview first and every area once', () => {
    const result = reorder(ORDER, { overview: 90, quests: 40, logs: 20, maps: 1 });
    expect(result[0]).toBe('overview');
    expect([...result].sort()).toEqual([...ORDER].sort());
  });

  it('leaves nobody used clearly more often behind, also past areas used alike', () => {
    expect(reorder(['quests', 'shops', 'logs'], { logs: 5, shops: 3, quests: 1 })).toEqual(['logs', 'quests', 'shops']);
    expect(reorder(ORDER, { encounters: 1, maps: 3, quests: 5, logs: 20 })).toEqual(['overview', 'logs', 'quests', 'encounters', 'maps']);
  });

  it('does not swap back once two areas are used alike', () => {
    const swapped = reorder(ORDER, { encounters: 0, maps: 3 });
    expect(reorder(swapped, { encounters: 4, maps: 3 })).toEqual(swapped);
  });
});

describe('counting', () => {
  it('counts per campaign and role', () => {
    const use = open(open(empty, 'logs', 3), 'maps', 1, 'abc:player');
    expect(use.campaigns['abc:dm'].counts).toEqual({ logs: 3 });
    expect(use.campaigns['abc:dm'].next[1]).toBe('logs');
    expect(use.campaigns['abc:player'].next).toEqual(ORDER);
  });

  it('halves the counts so new habits can win, and keeps 30 campaigns', () => {
    expect(open(empty, 'maps', 301).campaigns['abc:dm'].counts.maps).toBe(150);
    let use = empty;
    for (let index = 0; index < 35; index += 1) use = open(use, 'maps', 1, `c${index}:dm`);
    expect(Object.keys(use.campaigns)).toHaveLength(30);
    expect(use.campaigns['c34:dm']).toBeDefined();
    expect(use.campaigns['c0:dm']).toBeUndefined();
  });
});

describe('stored counts', () => {
  it('reads back what it wrote', () => {
    const use = open(empty, 'logs', 3);
    expect(parseMenuUse(JSON.stringify(use), 'me')).toEqual(use);
  });

  it('starts anew for another account and for anything unexpected', () => {
    const use = open(empty, 'logs', 3);
    expect(parseMenuUse(JSON.stringify(use), 'you')).toEqual({ owner: 'you', campaigns: {} });
    const campaign = use.campaigns['abc:dm'];
    for (const bad of [null, '{', '[]', { ...use, seenAt: 1 }, { ...use, campaigns: { a: { ...campaign, counts: { castle: 1 } } } }, { ...use, campaigns: { a: { ...campaign, counts: { maps: 1.5 } } } }, { ...use, campaigns: { a: { ...campaign, next: ['maps', 'maps'] } } }]) {
      expect(parseMenuUse(typeof bad === 'string' || bad === null ? bad : JSON.stringify(bad), 'me')).toEqual(empty);
    }
  });
});
