import { describe, expect, it } from 'vitest';
import type { RoadLine } from '../../network/roads';
import type { Route } from '../../network/route';
import { routePainter } from '../roadLines';

/** Where lines begin that are painted */
function begun(lines: readonly RoadLine[], routes: readonly Route[]): number[] {
  const starts: number[] = [];
  let open = false;
  const known: Record<string, unknown> = { beginPath: () => (open = false), lineTo: (x: number) => (open || starts.push(x), (open = true)) };
  const context = new Proxy(known, { get: (own, name: string) => own[name] ?? (() => undefined), set: () => true });
  routePainter(lines, routes, 0, [])(context as unknown as CanvasRenderingContext2D, { x: 0, y: 0, scale: 1, width: 100, height: 100 }, 1);
  return [...new Set(starts)];
}

describe('planning a route on the map', () => {
  const road = (id: string, x: number): RoadLine => ({ id, kind: 'road', terrain: 'grassland', points: [{ x, y: 0 }, { x, y: 50 }] });
  const lines = [road('a', 1), road('b', 2)];
  const route: Route = { miles: 1, minutes: 20, sections: [{ line: 'a', kind: 'road', terrain: 'grassland', miles: 1, minutes: 20, points: lines[0].points }] };

  it('shows the other roads only until a way is found', () => {
    expect(begun(lines, [])).toEqual([1, 2]);
    expect(begun(lines, [route])).toEqual([1]);
  });
});
