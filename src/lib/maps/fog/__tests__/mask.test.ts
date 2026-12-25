import { describe, expect, it } from 'vitest';
import { coveredMask, FOG_CELL, joined, packedCells, shownCells, showsPoint, tileState, unpackedCells, withShape, type FogMask } from '../mask';

const count = (cells: Uint8Array) => cells.reduce((sum, value) => sum + value, 0);
const at = ({ columns }: FogMask, x: number, y: number) => Math.floor(y / FOG_CELL) * columns + Math.floor(x / FOG_CELL);
const small = coveredMask({ width: 400, height: 300 });

describe('mask of the fog', () => {
  it('starts covered, with cells that fit into tiles and tell nothing about the size', () => {
    expect(512 % FOG_CELL).toBe(0);
    for (const [width, height, columns, rows] of [[400, 300, 50, 38], [5000, 8192, 625, 1024], [1, 1, 1, 1]]) {
      const mask = coveredMask({ width, height });
      expect([mask.columns, mask.rows, count(mask.open)]).toEqual([columns, rows, 0]);
    }
  });

  it('uncovers along a stroke, without gaps between its points', () => {
    const mask = withShape(small, { kind: 'brush', points: [{ x: 50, y: 50 }, { x: 350, y: 250 }], radius: 20 }, true);
    for (const [x, y, open] of [[50, 50, 1], [200, 150, 1], [350, 250, 1], [200, 100, 0], [20, 50, 0], [380, 290, 0]]) expect(mask.open[at(mask, x, y)]).toBe(open);
    expect(count(withShape(small, { kind: 'brush', points: [{ x: 100, y: 100 }], radius: 60 }, true).open) * 64 / (Math.PI * 3600)).toBeCloseTo(1, 1);
    expect(count(small.open)).toBe(0);
  });

  it('knows boxes, rounds and lassos in any direction, also beyond the rim', () => {
    const box = withShape(small, { kind: 'box', from: { x: 200, y: 100 }, to: { x: 104, y: 20 } }, true);
    expect(count(box.open)).toBe(12 * 11);
    expect(count(withShape(small, { kind: 'box', from: { x: -500, y: -500 }, to: { x: 5000, y: 5000 } }, true).open)).toBe(small.open.length);
    const round = withShape(small, { kind: 'round', from: { x: 0, y: 0 }, to: { x: 400, y: 200 } }, true);
    expect([round.open[at(round, 200, 100)], round.open[at(round, 10, 10)]]).toEqual([1, 0]);
    const lasso = withShape(small, { kind: 'area', points: [{ x: 100, y: 0 }, { x: 200, y: 200 }, { x: 0, y: 200 }] }, true);
    expect([lasso.open[at(lasso, 100, 150)], lasso.open[at(lasso, 20, 50)]]).toEqual([1, 0]);
    for (const points of [[], [{ x: 5, y: 5 }], [{ x: 5, y: 5 }, { x: 90, y: 90 }]]) expect(count(withShape(small, { kind: 'area', points }, true).open)).toBe(0);
  });

  it('covers again', () => {
    const all = withShape(small, { kind: 'all' }, true);
    const less = withShape(all, { kind: 'box', from: { x: 0, y: 0 }, to: { x: 40, y: 40 } }, false);
    expect(count(all.open) - count(less.open)).toBe(25);
    expect(count(withShape(less, { kind: 'all' }, false).open)).toBe(0);
  });

  it('shows 16 px less at every edge, but none at the rim of the map', () => {
    const mask = withShape(small, { kind: 'box', from: { x: 0, y: 0 }, to: { x: 40, y: 40 } }, true);
    expect(count(shownCells(mask))).toBe(3 * 3);
    expect(count(shownCells(withShape(small, { kind: 'all' }, true)))).toBe(small.open.length);
    // Never more than is uncovered
    const spots = withShape(withShape(small, { kind: 'brush', points: [{ x: 90, y: 90 }, { x: 180, y: 95 }], radius: 31 }, true), { kind: 'round', from: { x: 120, y: 80 }, to: { x: 140, y: 100 } }, false);
    shownCells(spots).forEach((shown, index) => expect(shown).toBeLessThanOrEqual(spots.open[index]));
  });

  it('says whether a point is seen', () => {
    const mask = withShape(small, { kind: 'box', from: { x: 300, y: 200 }, to: { x: 400, y: 300 } }, true);
    const shown = shownCells(mask);
    for (const [x, y, seen] of [[400, 300, true], [350, 250, true], [301, 250, false], [10, 10, false], [401, 250, false], [Number.NaN, 250, false]] as const) expect(showsPoint(mask, shown, { x, y })).toBe(seen);
  });

  it('joins what two groups know', () => {
    const [left, right] = [0, 200].map((x) => withShape(small, { kind: 'box', from: { x, y: 0 }, to: { x: x + 40, y: 40 } }, true));
    expect(count(joined(left, right).open)).toBe(50);
    expect(() => joined(left, coveredMask({ width: 401, height: 300 }))).toThrow();
  });

  it('tells open, partly open and closed tiles apart, small ones at the rim too', () => {
    const map = coveredMask({ width: 1200, height: 600 });
    const mask = withShape(map, { kind: 'box', from: { x: 480, y: 0 }, to: { x: 1200, y: 600 } }, true);
    const shown = shownCells(mask);
    expect([[0, 0], [1, 0], [2, 1]].map(([x, y]) => tileState(mask, shown, { x, y }))).toEqual(['partly', 'open', 'open']);
    expect(tileState(map, shownCells(map), { x: 0, y: 0 })).toBe('closed');
  });

  it('packs cells and refuses other bytes', () => {
    const cells = Uint8Array.from([1, 0, 0, 1, 1, 0, 0, 0, 1, 1]);
    const packed = packedCells(cells);
    expect(packed).toHaveLength(2);
    expect(unpackedCells(packed, 10)).toEqual(cells);
    expect(unpackedCells(packed, 17)).toBeNull();
    expect(unpackedCells(Uint8Array.from([0, 0b100]), 10)).toBeNull();
  });
});
