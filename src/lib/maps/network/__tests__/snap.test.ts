import { describe, expect, it } from 'vitest';
import { snapped } from '../snap';
import type { RoadLine } from '../roads';

const road: RoadLine = { id: 'a', kind: 'path', terrain: 'forest', points: [{ x: 0, y: 0 }, { x: 100, y: 0 }] };

describe('setting a point by hand', () => {
  it('takes a close place first, then a bend, then the line, otherwise the spot itself', () => {
    expect(snapped({ x: 4, y: 3 }, 10, [{ x: 9, y: 3 }], [road])).toEqual({ x: 9, y: 3 });
    expect(snapped({ x: 4, y: 3 }, 10, [], [road])).toEqual({ x: 0, y: 0 });
    expect(snapped({ x: 50.04, y: 3 }, 10, [], [road])).toEqual({ x: 50, y: 0 });
    expect(snapped({ x: 50.04, y: 30 }, 10, [], [road])).toEqual({ x: 50, y: 30 });
  });
});
