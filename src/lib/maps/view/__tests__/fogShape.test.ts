import { describe, expect, it } from 'vitest';
import { fogShape, type FogEdge } from '../fogShape';
import type { FogCells } from '../scene';

/** Open cells from `from` to `to` in a square */
const cells = (side: number, from: number, to: number): FogCells => ({ columns: side, rows: side, open: Uint8Array.from({ length: side * side }, (_, index) => (Math.min(index % side, Math.floor(index / side)) >= from && Math.max(index % side, Math.floor(index / side)) < to ? 1 : 0)) });
const edge = (more: Partial<FogEdge> = {}): FogEdge => ({ look: 'clouds', beyond: 'fog', start: { column: 0, row: 0 }, ...more });
const at = ({ columns, hole }: ReturnType<typeof fogShape>, column: number, row: number) => hole[(row + 1) * columns + column + 1];

describe('fogShape', () => {
  it.each(['clouds', 'parchment'] as const)('never lets a covered cell through (%s)', (look) => {
    const area = cells(40, 8, 30);
    const shape = fogShape(area, edge({ look }));
    area.open.forEach((value, index) => {
      if (!value) expect(at(shape, index % 40, Math.floor(index / 40))).toBe(0);
    });
    expect(at(shape, 19, 19)).toBe(255);
    // Fog comes in from beyond, too
    expect(shape.hole.subarray(0, shape.columns).every((value) => value === 0)).toBe(true);
  });

  it.each([['clouds', 50], ['parchment', 95]] as const)('shows little at the last cell, where its corners would be seen (%s)', (look, most) => {
    const area = cells(60, 8, 52);
    const shape = fogShape(area, edge({ look }));
    for (let along = 8; along < 52; along += 1) expect(at(shape, along, 8)).toBeLessThan(most);
  });

  it.each(['clouds', 'parchment'] as const)('keeps the middle of a narrow way clear (%s)', (look) => {
    const way: FogCells = { columns: 40, rows: 40, open: Uint8Array.from({ length: 1600 }, (_, index) => (index % 40 >= 18 && index % 40 < 22 ? 1 : 0)) };
    const shape = fogShape(way, edge({ look }));
    const middle = Array.from({ length: 30 }, (_, row) => Math.max(at(shape, 19, row + 5), at(shape, 20, row + 5)));
    expect(middle.reduce((sum, value) => sum + value, 0) / middle.length).toBeGreaterThan(170);
  });

  it('leaves the rim of a wholly open map clear for DM roles, and draws it softly for players', () => {
    const all = cells(20, 0, 20);
    expect(fogShape(all, edge({ beyond: 'nothing' })).hole.every((value) => value === 255)).toBe(true);
    expect(at(fogShape(all, edge()), 0, 10)).toBeLessThan(200);
  });

  it('draws the same edge when the box starts somewhere else', () => {
    const one = fogShape(cells(40, 10, 30), edge());
    const moved: FogCells = { columns: 32, rows: 32, open: new Uint8Array(1024) };
    for (let row = 0; row < 32; row += 1) for (let column = 0; column < 32; column += 1) moved.open[row * 32 + column] = cells(40, 10, 30).open[(row + 8) * 40 + column + 8];
    const other = fogShape(moved, edge({ start: { column: 8, row: 8 }, look: 'parchment' }));
    const same = fogShape(cells(40, 10, 30), edge({ look: 'parchment' }));
    expect(at(other, 4, 12)).toBe(at(same, 12, 20));
    expect(one.rim).toBeNull();
    expect(other.rim).not.toBeNull();
  });
});
