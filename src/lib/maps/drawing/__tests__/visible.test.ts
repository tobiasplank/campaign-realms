import { describe, expect, it } from 'vitest';
import { wallSpot, type Outline } from '../outline';
import type { DrawingPart, LinePart, StrokePart } from '../parts';
import { pictureParts, reachingIntoSecret } from '../visible';
import { barrel, EVERY_KIND, idOf, room } from './examples';

const shown = (parts: DrawingPart[]) => pictureParts(parts).map((part) => part.id);

describe('what players see of a drawing', () => {
  it('paints neither secret parts nor places, from the bottom to the top', () => {
    expect(shown(EVERY_KIND)).toEqual([3, 1, 2, 4, 5, 7].map(idOf));
  });

  it('shows plain wall where a secret door is', () => {
    const doors = [{ id: idOf(21), kind: 'door', wall: 0, at: 0.5, width: 1 }, { id: idOf(22), kind: 'door', wall: 1, at: 0.5, width: 1, secret: true }] as const;
    const parts: DrawingPart[] = [room(1, { openings: [...doors] })];
    expect(pictureParts(parts)).toEqual([room(1, { openings: [doors[0]] })]);
    expect(JSON.stringify(pictureParts(parts))).not.toContain('secret');
    // The drawing itself keeps the door
    expect(parts).toEqual([room(1, { openings: [...doors] })]);
  });

  it('hides everything that stands in a secret room', () => {
    const inside: DrawingPart[] = [
      barrel(2, { x: 11, y: 6 }),
      // Its middle lies on the wall
      barrel(3, { x: 14, y: 6 }),
      { id: idOf(4), kind: 'label', order: 0, text: 'Treasury', x: 12, y: 7, size: 1, turn: 0 },
      { id: idOf(5), kind: 'stroke', order: 0, material: 'gold@1', points: [{ x: 11, y: 6 }, { x: 12, y: 7 }], width: 1, opacity: 100, soft: 0 },
      { id: idOf(6), kind: 'area', order: 0, material: 'gold@1', outline: { shape: 'oval', x: 12, y: 6.5, width: 2, height: 1, turn: 0 }, soft: 0 },
      room(7, { outline: { shape: 'corners', corners: [{ x: 10, y: 5 }, { x: 11, y: 5 }, { x: 11, y: 6 }] } }),
    ];
    const outside: DrawingPart[] = [barrel(8, { x: 14.5, y: 6 }), { id: idOf(9), kind: 'line', order: 0, line: 'road', material: 'gravel@1', points: [{ x: 11, y: 6 }, { x: 20, y: 6 }], width: 1 }];
    expect(shown([room(1, { secret: true }), ...inside, ...outside])).toEqual([idOf(9), idOf(8)]);
    // The same parts show when the room does
    expect(shown([room(1), ...inside, ...outside])).toHaveLength(inside.length + outside.length + 1);
  });

  it('hides what stands at the wall of a round secret room', () => {
    const tower: Outline = { shape: 'oval', x: 10, y: 10, width: 9, height: 6, turn: 20 };
    const parts = Array.from({ length: 200 }, (_, index) => {
      const { x, y } = wallSpot(tower, 0, index / 200);
      return barrel(index + 2, { x, y });
    });
    expect(shown([room(1, { outline: tower, secret: true }), ...parts, barrel(900, { x: 16, y: 10 })])).toEqual([idOf(900)]);
  });

  const box = (x: number, y: number, width: number, height: number): Outline => ({ shape: 'corners', corners: [{ x, y }, { x: x + width, y }, { x: x + width, y: y + height }, { x, y: y + height }] });
  const path = (id: number, ...points: [number, number][]): LinePart => ({ id: idOf(id), kind: 'line', order: 0, line: 'path', material: 'gravel@1', points: points.map(([x, y]) => ({ x, y })), width: 1 });
  /** Two secret rooms side by side, 4 cells each */
  const pair = [room(1, { outline: box(0, 0, 4, 4), secret: true }), room(2, { outline: box(4, 0, 4, 4), secret: true })];

  it('hides what runs through several secret rooms', () => {
    const carpet: DrawingPart = { id: idOf(4), kind: 'area', order: 0, material: 'carpet@1', outline: box(2, 1, 4, 2), soft: 0 };
    expect(shown([...pair, path(3, [1, 2], [7, 2]), carpet])).toEqual([]);
    expect(shown([...pair, path(3, [1, 2], [7, 2], [9, 2]), carpet])).toEqual([idOf(3)]);
    // With one of them open, half of the path would give the other away
    expect(shown([pair[0], room(2, { outline: box(4, 0, 4, 4) }), path(3, [1, 2], [7, 2])])).toEqual([idOf(3), idOf(2)]);
  });

  it('hides what stands in the middle of a room whose outline crosses itself', () => {
    const star = [0, 2, 4, 1, 3].map((tip) => ({ x: 10 + 5 * Math.sin((tip * 2 * Math.PI) / 5), y: 10 - 5 * Math.cos((tip * 2 * Math.PI) / 5) }));
    expect(shown([room(1, { outline: { shape: 'corners', corners: star }, secret: true }), barrel(2, { x: 10, y: 10 }), barrel(3, { x: 10, y: 14.5 })])).toEqual([idOf(3)]);
  });

  it('never shows again what was rubbed out in a secret room', () => {
    const cut = { points: [{ x: 1, y: 2 }, { x: 4, y: 2 }], width: 2, soft: 0 };
    const trail: StrokePart = { id: idOf(3), kind: 'stroke', order: 0, material: 'dirt@1', points: [{ x: 1, y: 2 }, { x: 12, y: 2 }], width: 1, opacity: 100, soft: 0, cuts: [cut] };
    expect(pictureParts([pair[0], trail])).toEqual([trail]);
  });

  it('names what players see although it reaches into a secret room', () => {
    const reaching = (...parts: DrawingPart[]) => reachingIntoSecret([...pair, ...parts]).map((part) => part.id);
    expect(reaching(path(3, [1, 2], [12, 2]), barrel(4, { x: 8.2, y: 2, width: 3 }))).toEqual([idOf(3), idOf(4)]);
    // Also when only the way between two points crosses it
    expect(reaching(path(3, [-5, 2], [20, 2]))).toEqual([idOf(3)]);
    // A meadow around the rooms says nothing, a hole rubbed into it does
    const meadow: StrokePart = { id: idOf(3), kind: 'stroke', order: 0, material: 'grass@1', points: [{ x: -9, y: -9 }], width: 60, opacity: 100, soft: 0 };
    expect(reaching(meadow)).toEqual([]);
    expect(reaching({ ...meadow, cuts: [{ points: [{ x: 2, y: 2 }], width: 3, soft: 0 }] })).toEqual([idOf(3)]);
    // A neighbour behind the same wall, a path up to it, hidden parts and places
    expect(reaching(room(3, { outline: box(8, 0, 4, 4) }), path(4, [8, 2], [12, 2]), barrel(5, { x: 1, y: 1 }), { id: idOf(6), kind: 'place', order: 0, nodeId: idOf(80), x: 2, y: 2 })).toEqual([]);
    expect(reachingIntoSecret([path(3, [1, 2], [12, 2])])).toEqual([]);
  });
});
