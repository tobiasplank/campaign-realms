import { describe, expect, it } from 'vitest';
import type { MapMarks } from '../../marks';
import { NO_ROADS } from '../../network/roads';
import type { DrawingPart, PlacePart } from '../parts';
import { followMap, marksWith, overwritten, placesOf, seenAfter, withFollowed } from '../places';
import { placesHeldBack } from '../visible';
import { idOf, room } from './examples';

const PIXELS = 100;
const place = (number: number, nodeId: string, x: number, y: number): PlacePart => ({ kind: 'place', id: idOf(number), order: 0, nodeId, x, y });
const marks = (...places: [string, number, number][]): MapMarks => ({ placeId: null, links: [], roads: NO_ROADS, places: places.map(([nodeId, x, y]) => ({ id: `mark ${nodeId}`, nodeId, x, y })) });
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
    const result = marksWith(marks(['mill', 100, 100.4], ['inn', 7, 7]), [place(1, 'mill', 1, 1), place(2, 'port', 30, -2)], PIXELS, { width: 2000, height: 1000 }, new Set(), () => `new ${next++}`);
    expect(result.places).toEqual([
      { id: 'mark mill', nodeId: 'mill', x: 100, y: 100.4 },
      { id: 'new 0', nodeId: 'port', x: 2000, y: 0 },
    ]);
  });

  it('are named when "Done" replaces what someone changed on the map', () => {
    const drawn = [place(1, 'mill', 9, 9), place(2, 'inn', 6, 6), place(4, 'vault', 7, 7)];
    const before = [seen('mill', 1, 1), seen('inn', 2, 2), seen('port', 3, 3), seen('well', 4, 4)];
    const now = marks(['mill', 300, 400], ['port', 500, 500], ['well', 400, 400], ['new', 10, 10], ['vault', 100, 100]);
    // The well only goes in the drawing, the new place only came on the map: nothing is lost
    expect(overwritten(drawn, before, now, PIXELS, new Set(['vault']))).toEqual([{ nodeId: 'mill', how: 'moved' }, { nodeId: 'inn', how: 'back' }, { nodeId: 'port', how: 'off' }, { nodeId: 'vault', how: 'off' }]);
    expect(overwritten(drawn, before, marks(['mill', 900, 900], ['port', 300, 300]), PIXELS, new Set()).map(({ nodeId }) => nodeId)).toEqual(['inn']);
  });

  it('are still named after the drawing has followed the rest of the map', () => {
    const drawn = [place(1, 'mill', 9, 9), place(2, 'inn', 2, 2)];
    const now = marks(['mill', 300, 400], ['inn', 500, 500]);
    const before = [seen('mill', 1, 1), seen('inn', 2, 2)];
    const after = seenAfter(drawn, before, now, PIXELS);
    expect(after).toEqual([seen('inn', 5, 5), seen('mill', 1, 1)]);
    const followed = withFollowed(drawn, followMap(drawn, before, now, PIXELS));
    expect(overwritten(followed, after, now, PIXELS, new Set())).toEqual([{ nodeId: 'mill', how: 'moved' }]);
  });

  it('stay off the map in a hidden room, until a DM shows them there', () => {
    const corners = [{ x: 0, y: 0 }, { x: 8, y: 0 }, { x: 8, y: 8 }, { x: 0, y: 8 }];
    const parts = [room(5, { secret: true, outline: { shape: 'corners', corners } }), place(1, 'mill', 4, 4), place(2, 'inn', 20, 4)];
    expect([...placesHeldBack(parts)]).toEqual(['mill']);
    expect([...placesHeldBack([...parts.slice(0, 1), { ...place(1, 'mill', 4, 4), shownIn: [idOf(5)] }])]).toEqual([]);
    // A room hidden later asks anew
    expect([...placesHeldBack([...parts.slice(0, 1), { ...place(1, 'mill', 4, 4), shownIn: [idOf(6)] }])]).toEqual(['mill']);
    // Another DM put the same place somewhere else at the same time: it doesn't slip through
    const twice = [...parts, place(9, 'mill', 20, 20)];
    expect(marksWith(marks(['mill', 5, 5]), twice, PIXELS, { width: 5000, height: 5000 }, placesHeldBack(twice), () => 'new').places.map(({ nodeId }) => nodeId)).toEqual(['inn']);
  });
});
