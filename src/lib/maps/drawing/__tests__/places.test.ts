import { describe, expect, it } from 'vitest';
import type { MapMarks } from '../../marks';
import type { DrawingPart, PlacePart } from '../parts';
import { followMap, marksWith, placesOf, withFollowed } from '../places';
import { placesInSecret } from '../visible';
import { idOf, room } from './examples';

const PIXELS = 100;
const place = (number: number, nodeId: string, x: number, y: number): PlacePart => ({ kind: 'place', id: idOf(number), order: 0, nodeId, x, y });
const marks = (...places: [string, number, number][]): MapMarks => ({ placeId: null, links: [], places: places.map(([nodeId, x, y]) => ({ id: `mark ${nodeId}`, nodeId, x, y })) });
const seen = (nodeId: string, x: number, y: number) => ({ nodeId, x, y });

describe('places of a drawing and its map', () => {
  it('stand once, the same one in every browser', () => {
    const [first, second] = [place(1, 'mill', 1, 1), place(2, 'mill', 5, 5)];
    expect(placesOf([second, first])).toEqual([first]);
    expect(placesOf([first, second])).toEqual([first]);
  });

  it('come into the drawing when a DM puts, moves or takes off one on the map', () => {
    const parts: DrawingPart[] = [place(1, 'mill', 1, 1), place(2, 'inn', 2, 2)];
    const followed = followMap(parts, [seen('mill', 1, 1), seen('inn', 2, 2)], marks(['mill', 300, 400], ['port', 50, 60]), PIXELS);
    expect(followed.changed).toEqual([{ ...parts[0], x: 3, y: 4 }, { kind: 'place', id: 'mark port', order: 0, nodeId: 'port', x: 0.5, y: 0.6 }]);
    expect(followed.removed).toEqual([idOf(2)]);
    expect(withFollowed(parts, followed).map((part) => part.id)).toEqual([idOf(1), 'mark port']);
  });

  it('stay as the drawing has them when both changed, and when nothing did', () => {
    const moved = [place(1, 'mill', 9, 9)];
    expect(followMap(moved, [seen('mill', 1, 1)], marks(['mill', 300, 400]), PIXELS)).toEqual({ changed: [], removed: [] });
    // Taken off the drawing, moved by nobody on the map
    expect(followMap([], [seen('mill', 1, 1)], marks(['mill', 100, 100]), PIXELS)).toEqual({ changed: [], removed: [] });
    // A pixel of rounding is no change
    expect(followMap(moved, [seen('mill', 9, 9)], marks(['mill', 900.9, 900]), PIXELS)).toEqual({ changed: [], removed: [] });
  });

  it('keep their marks on the map, and those beyond the edge stand at it', () => {
    let next = 0;
    const result = marksWith(marks(['mill', 100, 100.4], ['inn', 7, 7]), [place(1, 'mill', 1, 1), place(2, 'port', 30, -2)], PIXELS, { width: 2000, height: 1000 }, () => `new ${next++}`);
    expect(result.places).toEqual([
      { id: 'mark mill', nodeId: 'mill', x: 100, y: 100.4 },
      { id: 'new 0', nodeId: 'port', x: 2000, y: 0 },
    ]);
  });

  it('are named when they stand in a hidden room', () => {
    const corners = [{ x: 0, y: 0 }, { x: 8, y: 0 }, { x: 8, y: 8 }, { x: 0, y: 8 }];
    const parts = [room(5, { secret: true, outline: { shape: 'corners', corners } }), place(1, 'mill', 4, 4), place(2, 'inn', 20, 4)];
    expect(placesInSecret(parts).map(({ nodeId }) => nodeId)).toEqual(['mill']);
  });
});
