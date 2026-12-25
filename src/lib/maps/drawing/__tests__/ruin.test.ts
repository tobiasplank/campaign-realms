import { describe, expect, it } from 'vitest';
import type { Outline } from '../outline';
import { ruinOf } from '../ruin';

const outline: Outline = { shape: 'corners', corners: [{ x: 4, y: 4 }, { x: 16, y: 4 }, { x: 16, y: 12 }, { x: 4, y: 12 }] };
const ruin = (decay: number, openings: Parameters<typeof ruinOf>[0]['openings'] = []) => ruinOf({ outline, openings, decay });

describe('ruinOf', () => {
  it('leaves an intact room alone', () => {
    expect(ruin(0)).toEqual({ bites: [], stones: [], bare: [] });
  });
  it('gives the same ruin every time, and more of it with more decay', () => {
    expect(ruin(60)).toEqual(ruin(60));
    const [some, more, most] = [ruin(30), ruin(60), ruin(100)];
    for (const what of ['bites', 'bare'] as const) {
      expect(more[what].length).toBeGreaterThan(some[what].length);
      expect(most[what].length).toBeGreaterThan(more[what].length);
    }
    expect(most.stones.length).toBeGreaterThan(some.stones.length);
  });
  it('keeps the bare spots where they are while decay grows', () => {
    const later = new Set(ruin(70).bare.map(({ x, y }) => `${x} ${y}`));
    expect(ruin(40).bare.every(({ x, y }) => later.has(`${x} ${y}`))).toBe(true);
  });
  it('leaves the wall beside a door', () => {
    const { bites } = ruin(100, [{ id: 'd', wall: 0, at: 0.5, width: 1, kind: 'door' }]);
    expect(bites.length).toBeGreaterThan(0);
    // 0.35 cells of wall beside the door, a bite reaches half a wall away from its middle
    expect(bites.filter(({ x, y }) => Math.hypot(x - 10, y - 4) < 0.8)).toEqual([]);
  });
  it('lets stones fall no further than a tile looks past its rim, and works on round and huge rooms', () => {
    for (const stones of ruin(100).stones) for (const { x, y } of stones) expect(x > 3.2 && x < 16.8 && y > 3.2 && y < 12.8).toBe(true);
    const huge = ruinOf({ outline: { shape: 'oval', x: 200, y: 200, width: 390, height: 390, turn: 0 }, openings: [], decay: 100 });
    expect(huge.bites.length).toBeGreaterThan(100);
    expect(huge.bites.length).toBeLessThan(8100);
    expect(huge.bare.length).toBeLessThan(6500);
  });
});
