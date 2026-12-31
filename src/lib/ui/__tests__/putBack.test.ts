/** A removed row of a form that comes back with "Undo" */
import { describe, expect, it } from 'vitest';
import { placeAmong, putBack } from '../putBack';

describe('a removed row that comes back', () => {
  const back = (list: string[], max = 5) => putBack(list, 'rope', 1, max, (entry) => entry);
  it('leaves alone what changed since', () => expect(back(['oil', 'torch', 'lamp'])).toEqual(['oil', 'rope', 'torch', 'lamp']));
  it('comes back once', () => expect(back(['oil', 'rope'])).toEqual(['oil', 'rope']));
  it('has no room in a full list', () => expect(back(['oil', 'torch'], 2)).toBeNull());

  it('finds its place in whatever order several come back', () => {
    const order = ['a', 'b', 'c', 'd'];
    for (const coming of [['a', 'b', 'c'], ['a', 'c', 'b'], ['b', 'a', 'c'], ['b', 'c', 'a'], ['c', 'a', 'b'], ['c', 'b', 'a']]) {
      const list = coming.reduce((now, id) => putBack(now, id, placeAmong(now, id, order), 9, (entry) => entry) ?? [], ['d']);
      expect([coming, list]).toEqual([coming, order]);
    }
  });
});
