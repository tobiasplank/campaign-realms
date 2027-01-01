import { describe, expect, it, vi } from 'vitest';
import { childrenOf, tileName } from '../../tiles';
import { coveredMask, withShape } from '../mask';
import { fogWork, isShift, mapTile, newShift, nextStep, parentOf, tilesAbove, viewTile } from '../viewTiles';

// Draws whole pictures: a busy computer takes longer than the usual five seconds
vi.setConfig({ testTimeout: 30_000 });

const map = coveredMask({ width: 8192, height: 4096 });
const shift = { x: 5, y: 9 };
const box = (x: number, y: number, edge: number) => ({ kind: 'box', from: { x, y }, to: { x: x + edge, y: y + edge } }) as const;
const names = (tiles: readonly { tile: Parameters<typeof tileName>[0] }[]) => tiles.map(({ tile }) => tileName(tile));

describe('tiles of a view', () => {
  it('moves tiles there and back', () => {
    expect([newShift(() => 0), newShift(() => 0.9999)]).toEqual([{ x: 0, y: 0 }, { x: 63, y: 63 }]);
    expect(isShift(newShift(() => 0.5))).toBe(true);
    for (const wrong of [{ x: -1, y: 0 }, { x: 0, y: 64 }, { x: 0.5, y: 0 }]) expect(isShift(wrong)).toBe(false);
    expect(mapTile(viewTile({ x: 3, y: 2 }, shift), shift)).toEqual({ level: 0, x: 3, y: 2 });
  });

  it('knows what a coarser tile is made of', () => {
    for (const child of childrenOf({ level: 3, x: 4, y: 7 })) expect(parentOf(child)).toEqual({ level: 3, x: 4, y: 7 });
  });

  it('has levels only for the area that is seen, whatever the size of the map', () => {
    const spot = withShape(map, box(1100, 1100, 300), true);
    const levels = (mask: typeof map) => tilesAbove(fogWork(null, mask, shift).make.map(({ tile }) => tile).filter(({ level }) => level === 0)).length;
    expect(levels(spot)).toBe(1);
    // The same spot on a small map
    expect(levels(withShape(coveredMask({ width: 2000, height: 2000 }), box(1100, 1100, 300), true))).toBe(1);
    expect(levels(withShape(map, { kind: 'all' }, true))).toBe(5);
    expect(tilesAbove([])).toEqual([]);
  });

  it('makes nothing for a group that sees nothing, also after a stroke too thin to show', () => {
    expect(fogWork(null, map, shift)).toEqual({ make: [], drop: [] });
    expect(fogWork(null, withShape(map, { kind: 'brush', points: [{ x: 900, y: 900 }], radius: 14 }, true), shift)).toEqual({ make: [], drop: [] });
  });

  it('makes only touched tiles and all above them, finest first', () => {
    const before = withShape(map, box(0, 0, 4096), true);
    const { make, drop } = fogWork(before, withShape(before, box(4096, 0, 200), true), shift);
    // The stroke also shows the cells that lay at the edge before, in the tile to the left
    expect(names(make).filter((name) => name.startsWith('0/'))).toEqual(['0/12/9', '0/13/9']);
    expect(make.map(({ tile }) => tile.level)).toEqual([...make.map(({ tile }) => tile.level)].sort());
    const made = new Set(names(make));
    for (const { tile } of make.filter(({ tile }) => tile.level > 0)) expect(childrenOf(tile).some((child) => made.has(tileName(child)))).toBe(true);
    expect(make.length).toBeLessThan(12);
    expect(drop).toEqual([]);
  });

  it('gives the same tiles step by step as at once', () => {
    const strokes = [box(100, 100, 900), box(3000, 2000, 1500), box(700, 700, 3000)];
    const view = new Map<string, number>();
    let mask = map;
    const step = (next: typeof map, turn: number) => {
      const { make, drop } = fogWork(turn === 0 ? null : mask, next, shift);
      for (const tile of drop) view.delete(tileName(tile));
      for (const name of names(make)) view.set(name, turn);
      mask = next;
    };
    strokes.forEach((stroke, turn) => step(withShape(mask, stroke, true), turn));
    expect([...view.keys()].sort()).toEqual(names(fogWork(null, mask, shift).make).sort());
    step(withShape(mask, box(2000, 0, 6000), false), 3);
    expect([...view.keys()].sort()).toEqual(names(fogWork(null, mask, shift).make).sort());
    step(withShape(mask, { kind: 'all' }, false), 4);
    expect(view.size).toBe(0);
  });

  it('goes to what is wanted in steps, covering first', () => {
    const stored = withShape(map, box(0, 0, 1000), true);
    const wanted = withShape(withShape(map, { kind: 'all' }, true), box(0, 0, 500), false);
    const first = nextStep(stored, wanted);
    expect(first?.open).toEqual(withShape(stored, box(0, 0, 500), false).open);
    let [mask, steps] = [stored, 0];
    for (let next = nextStep(mask, wanted); next; next = nextStep(mask, wanted), steps += 1) {
      const { make } = fogWork(mask, next, shift);
      // A block, the edge around it and what lies above
      expect(make.length).toBeLessThanOrEqual(50);
      mask = next;
    }
    expect(mask.open).toEqual(wanted.open);
    expect(steps).toBe(1 + 4 * 2);
    expect(nextStep(wanted, wanted)).toBeNull();
  });
});
