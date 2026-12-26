import { describe, expect, it } from 'vitest';
import { CELLS_MAX, DRAWING_LIMITS, inDrawingOrder, parsePart } from '../parts';
import { barrel, EVERY_KIND, idOf, room } from './examples';

const wire = (value: unknown): unknown => JSON.parse(JSON.stringify(value));

describe('parts of a drawing', () => {
  it.each(EVERY_KIND)('reads a $kind as it was written', (part) => {
    expect(parsePart(wire(part))).toEqual(part);
  });

  it.each(EVERY_KIND)('refuses a $kind with an unknown or a missing field', (part) => {
    expect(parsePart({ ...part, note: 'x' })).toBeNull();
    for (const key of Object.keys(part)) {
      if (['secret', 'group', 'locked', 'ai', 'mirrored', 'cuts', 'shownIn'].includes(key)) continue;
      expect(parsePart(Object.fromEntries(Object.entries(part).filter(([name]) => name !== key))), key).toBeNull();
    }
  });

  it.each([null, 3, 'object', [], {}, { ...barrel(1), kind: 'dragon' }, { ...barrel(1), kind: 'toString' }])('refuses what is no part (%j)', (value) => {
    expect(parsePart(value)).toBeNull();
  });

  it.each([
    { id: 'x' },
    { order: 0.5 },
    { order: DRAWING_LIMITS.order + 1 },
    { secret: false },
    { locked: 'yes' },
    { group: 'x' },
    { ai: true },
    { asset: 'wine-barrel' },
    { asset: 'wine-barrel@0' },
    { asset: '../barrel@1' },
    { x: Number.NaN },
    { x: 2 * CELLS_MAX + 1 },
    { y: '3' },
    { width: 0 },
    { height: -1 },
    { turn: 361 },
    { mirrored: false },
  ])('refuses an object with %j', (change) => {
    expect(parsePart({ ...barrel(1), ...change })).toBeNull();
  });

  it('keeps numbers short and a full turn at zero', () => {
    expect(parsePart(barrel(1, { x: 1.23456, y: -0.0001, turn: 359.9999 }))).toEqual(barrel(1, { x: 1.235, y: 0, turn: 0 }));
    const tiny = parsePart(barrel(1, { y: -0.0001 }));
    expect(tiny?.kind === 'object' && Object.is(tiny.y, 0)).toBe(true);
  });

  it('reads the hidden rooms a thing is shown in, each once', () => {
    const place = { kind: 'place', id: idOf(1), order: 0, nodeId: idOf(2), x: 1, y: 1 };
    expect(parsePart({ ...place, shownIn: [idOf(3)] })).toEqual({ ...place, shownIn: [idOf(3)] });
    for (const shownIn of [[], [idOf(3), idOf(3)], ['room'], idOf(3), true, Array.from({ length: 21 }, (_, index) => idOf(index + 10))]) expect(parsePart({ ...place, shownIn })).toBeNull();
    expect(parsePart({ ...room(1), shownIn: [idOf(3)] })).toBeNull();
  });

  it('writes ids in one way', () => {
    expect(parsePart(barrel(1, { id: idOf(0xab).toUpperCase() }))?.id).toBe(idOf(0xab));
  });

  it('reads round rooms with doors in their one wall', () => {
    const tower = room(1, { outline: { shape: 'oval', x: 3, y: 3, width: 4, height: 4, turn: 0 }, openings: [{ id: idOf(2), kind: 'door', wall: 0, at: 0.25, width: 1 }] });
    expect(parsePart(wire(tower))).toEqual(tower);
    expect(parsePart({ ...tower, openings: [{ id: idOf(2), kind: 'door', wall: 1, at: 0.25, width: 1 }] })).toBeNull();
  });

  it('reads bent walls and drops a bend of nothing', () => {
    const corners = [{ x: 0, y: 0, bend: -0.25 }, { x: 4, y: 0 }, { x: 4, y: 4 }];
    const chapel = room(1, { outline: { shape: 'corners', corners } });
    expect(parsePart(wire(chapel))).toEqual(chapel);
    expect(parsePart(room(1, { outline: { shape: 'corners', corners: [{ x: 0, y: 0, bend: 0 }, ...corners.slice(1)] } }))).toEqual(room(1, { outline: { shape: 'corners', corners: [{ x: 0, y: 0 }, ...corners.slice(1)] } }));
  });

  it.each([
    { outline: { shape: 'corners', corners: [{ x: 0, y: 0 }, { x: 1, y: 1 }] } },
    { outline: { shape: 'corners', corners: [{ x: 0, y: 0, bend: 1.5 }, { x: 1, y: 1 }, { x: 0, y: 2 }] } },
    { outline: { shape: 'corners', corners: [{ x: 0, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 2 }], turn: 3 } },
    { outline: { shape: 'oval', x: 1, y: 1, width: 0, height: 2, turn: 0 } },
    { outline: { shape: 'oval', x: 1, y: 1, width: 2, height: 2, turn: 0, corners: [] } },
    { outline: { shape: 'star' } },
    { openings: [{ id: idOf(2), kind: 'door', wall: 4, at: 0.5, width: 1 }] },
    { openings: [{ id: idOf(2), kind: 'door', wall: 0, at: 1.1, width: 1 }] },
    { openings: [{ kind: 'door', wall: 0, at: 0.5, width: 1 }] },
    { openings: [0.2, 0.8].map((at) => ({ id: idOf(2), kind: 'door', wall: 0, at, width: 1 })) },
    { openings: [{ id: idOf(2), kind: 'hole', wall: 0, at: 0.5, width: 1 }] },
    { openings: [{ id: idOf(2), kind: 'door', wall: 0, at: 0.5, width: 1, secret: false }] },
    { openings: Array.from({ length: DRAWING_LIMITS.openings + 1 }, (_, index) => ({ id: idOf(index), kind: 'door', wall: 0, at: 0.5, width: 1 })) },
    { decay: 101 },
  ])('refuses a room with %j', (change) => {
    expect(parsePart({ ...room(1), ...change })).toBeNull();
  });

  it.each([
    { material: null },
    { cuts: [] },
    { cuts: [{ points: [], width: 1, soft: 0 }] },
    { cuts: [{ points: [{ x: 0, y: 0 }], width: 0, soft: 0 }] },
    { cuts: [{ points: [{ x: 0, y: 0 }], width: 1, soft: 0, order: 1 }] },
    { cuts: Array.from({ length: DRAWING_LIMITS.cuts + 1 }, () => ({ points: [{ x: 0, y: 0 }], width: 1, soft: 0 })) },
    { cuts: [600, 600].map((length) => ({ points: Array.from({ length }, () => ({ x: 0, y: 0 })), width: 1, soft: 0 })) },
  ])('refuses a stroke with %j', (change) => {
    expect(parsePart({ ...EVERY_KIND[0], ...change })).toBeNull();
  });

  it('refuses a line of too many points and a secret place', () => {
    const [, , , line] = EVERY_KIND;
    expect(parsePart({ ...line, points: Array.from({ length: DRAWING_LIMITS.points + 1 }, () => ({ x: 0, y: 0 })) })).toBeNull();
    expect(parsePart({ ...EVERY_KIND[7], secret: true })).toBeNull();
  });

  it('paints the same order on every device', () => {
    const parts = [barrel(3, { order: 1 }), barrel(2, { order: 1 }), barrel(9), room(1, { order: 50 }), EVERY_KIND[0], EVERY_KIND[2]];
    const order = [EVERY_KIND[2].id, EVERY_KIND[0].id, idOf(1), idOf(9), idOf(2), idOf(3)];
    expect(inDrawingOrder(parts).map((part) => part.id)).toEqual(order);
    expect(inDrawingOrder([...parts].reverse()).map((part) => part.id)).toEqual(order);
  });
});
