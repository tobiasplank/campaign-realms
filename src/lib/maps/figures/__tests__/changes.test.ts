import { describe, expect, it } from 'vitest';
import { changed, tooMany, undoing, type FigureChange } from '../changes';
import type { Figure } from '../figure';

const figure = (id: string, more: Partial<Figure> = {}): Figure => ({ id, tag: `t-${id}`, of: { kind: 'character', id: `c-${id}` }, size: 'medium', spot: `s-${id}`, x: 0, y: 0, ...more });
const marks = () => {
  let count = 0;
  return () => `m${(count += 1)}`;
};
const all = (figures: readonly Figure[], ...changes: readonly FigureChange[]) => changes.reduce(changed, figures);

describe('changes of single figures', () => {
  const [a, b] = [figure('a'), figure('b')];

  it('keeps both moves when two people move different figures at once', () => {
    const one: FigureChange = { do: 'move', spot: 'n1', to: [{ id: 'a', x: 5, y: 5 }] };
    const other: FigureChange = { do: 'move', spot: 'n2', to: [{ id: 'b', x: 9, y: 9 }] };
    expect(all([a, b], one, other)).toEqual(all([a, b], other, one));
    expect(all([a, b], one, other)).toEqual([{ ...a, x: 5, y: 5, spot: 'n1' }, { ...b, x: 9, y: 9, spot: 'n2' }]);
  });

  it('does nothing more the second time and leaves out figures that are gone', () => {
    const changes: FigureChange[] = [
      { do: 'place', figures: [figure('c')] },
      { do: 'move', spot: 'n', to: [{ id: 'a', x: 5, y: 5 }, { id: 'gone', x: 1, y: 1 }] },
      { do: 'keep', ids: ['a', 'gone'] },
      { do: 'size', ids: ['b'], size: 'large' },
      { do: 'drop', ids: ['b'] },
    ];
    for (const change of changes) {
      const once = changed([a, b], change);
      expect(changed(once, change)).toBe(once);
      expect(once).not.toEqual([a, b]);
    }
    expect(changed([a], { do: 'show', ids: ['a'] })).toEqual([a]);
  });

  it('a move applied again does not undo what a player did since', () => {
    const move: FigureChange = { do: 'move', spot: 'n', to: [{ id: 'a', x: 5, y: 5 }] };
    const after = all([a], move, { do: 'take', id: 'a', from: 'n', at: { x: 7, y: 7 } });
    expect(changed(after, move)).toBe(after);
  });

  it('never places the same character twice, and a figure that was kept back stays so', () => {
    const again = figure('z', { of: a.of, x: 40, y: 40 });
    expect(changed([a], { do: 'place', figures: [again] })).toEqual([{ ...again, id: 'a', tag: 't-a' }]);
    expect(changed([{ ...a, kept: true }], { do: 'place', figures: [again] })[0].kept).toBe(true);
    const marker = (id: string) => figure(id, { of: { kind: 'marker', name: 'Barrel' } });
    expect(changed([marker('m1')], { do: 'place', figures: [marker('m2')] })).toHaveLength(2);
  });

  it('takes a move over only from the very same spot and leaves the spot', () => {
    const at = { x: 3, y: 4 };
    expect(changed([a], { do: 'take', id: 'a', from: 's-a', at })).toEqual([{ ...a, ...at }]);
    const same = [a];
    expect(changed(same, { do: 'take', id: 'a', from: 'older', at })).toBe(same);
    // The player's second move started before the first was taken over
    expect(all([a], { do: 'take', id: 'a', from: 's-a', at }, { do: 'take', id: 'a', from: 's-a', at: { x: 8, y: 8 } })[0]).toMatchObject({ x: 8, y: 8, spot: 's-a' });
  });

  it('takes back every kind of change', () => {
    const before = [a, { ...b, size: 'large' as const, kept: true as const }];
    const changes: Exclude<FigureChange, { do: 'take' }>[] = [
      { do: 'place', figures: [figure('c')] },
      { do: 'place', figures: [figure('z', { of: a.of, x: 9 })] },
      { do: 'move', spot: 'n', to: [{ id: 'a', x: 5, y: 5 }, { id: 'b', x: 6, y: 6 }] },
      { do: 'size', ids: ['a', 'b'], size: 'huge' },
      { do: 'keep', ids: ['a', 'b'] },
      { do: 'show', ids: ['a', 'b'] },
      { do: 'drop', ids: ['b'] },
    ];
    const plain = (figures: readonly Figure[]) => figures.map(({ spot: _, tag: __, ...rest }) => rest);
    for (const change of changes) expect(plain(all(changed(before, change), ...undoing(before, change, marks())))).toEqual(plain(before));
  });

  it('takes back a move only while no DM role moved the figure since', () => {
    const move = { do: 'move', spot: 'n', to: [{ id: 'a', x: 5, y: 5 }] } as const;
    const later = all([a], move, { do: 'move', spot: 'n2', to: [{ id: 'a', x: 8, y: 8 }] });
    expect(all(later, ...undoing([a], move, marks()))).toBe(later);
  });

  it('gives a figure that comes back new marks', () => {
    const [back] = all(changed([a], { do: 'drop', ids: ['a'] }), ...undoing([a], { do: 'drop', ids: ['a'] }, marks()));
    expect([back.tag, back.spot]).toEqual(['m1', 'm2']);
  });

  it('says when a map is full, but always lets go', () => {
    const full = Array.from({ length: 200 }, (_, index) => figure(String(index)));
    expect(tooMany(full, { do: 'place', figures: [figure('new')] })).toBe(true);
    expect(tooMany(full, { do: 'place', figures: [figure('new', { of: full[0].of })] })).toBe(false);
    expect(tooMany([...full, figure('201')], { do: 'keep', ids: ['0'] })).toBe(false);
  });
});
