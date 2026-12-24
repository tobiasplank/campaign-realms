import { describe, expect, it } from 'vitest';
import { wallSpot, type Outline } from '../outline';
import type { DrawingPart } from '../parts';
import { pictureParts } from '../visible';
import { barrel, EVERY_KIND, idOf, room } from './examples';

const shown = (parts: DrawingPart[]) => pictureParts(parts).map((part) => part.id);

describe('what players see of a drawing', () => {
  it('paints neither secret parts nor places, from the bottom to the top', () => {
    expect(shown(EVERY_KIND)).toEqual([3, 1, 2, 4, 5, 7].map(idOf));
  });

  it('shows plain wall where a secret door is', () => {
    const doors = [{ kind: 'door', wall: 0, at: 0.5, width: 1 }, { kind: 'door', wall: 1, at: 0.5, width: 1, secret: true }] as const;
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
});
