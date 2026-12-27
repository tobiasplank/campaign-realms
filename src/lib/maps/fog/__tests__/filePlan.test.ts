import { describe, expect, it } from 'vitest';
import { filePlan } from '../filePlan';
import type { ViewFile } from '../view';

const tile = (x: number) => ({ level: 0, x, y: 0 });
const file = (name: string, ...xs: number[]): ViewFile => ({ path: name, key: 0, tiles: xs.map((x) => ({ ...tile(x), length: 100 })) });

describe('files of a save', () => {
  it('replaces a file with a changed or dropped tile as a whole and moves its other tiles', () => {
    const files = [file('a', 0, 1, 2), file('b', 3, 4), file('c', 5)];
    expect(filePlan(files, { make: [{ tile: tile(1), state: 'partly' }], drop: [tile(4)] })).toEqual({ rest: [files[2]], keep: [tile(0), tile(2), tile(3)] });
  });

  it('leaves all files when only new tiles come', () => {
    const files = [file('a', 0, 1)];
    expect(filePlan(files, { make: [{ tile: tile(9), state: 'open' }], drop: [] })).toEqual({ rest: files, keep: [] });
  });

  it('puts small files together when there are too many, and leaves full ones', () => {
    const files = [file('full', 100, 101, 102, 103, 104, 105, 106, 107), ...Array.from({ length: 60 }, (_, x) => file(`f${x}`, x))];
    const { rest, keep } = filePlan(files, { make: [{ tile: tile(200), state: 'open' }], drop: [] });
    expect(rest.map(({ path }) => path)).toEqual(['full']);
    expect(keep).toHaveLength(60);
  });
});
