import { describe, expect, it } from 'vitest';
import { wallSpot, type Outline } from '../outline';
import type { DrawingPart, LinePart, StrokePart } from '../parts';
import { doorsIntoSecret, heldBack, hiddenWithSecret, pictureParts, reachingIntoSecret } from '../visible';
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
    expect(reaching(path(3, [1, 2], [12, 2]))).toEqual([idOf(3)]);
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

  const hall = (id: number, x: number, y: number, width: number, height: number, change = {}) => room(id, { outline: box(x, y, width, height), ...change });

  it('shows an open hall between two secret rooms', () => {
    const [left, right] = [hall(1, 0, 0, 4, 4, { secret: true }), hall(2, 8, 0, 4, 4, { secret: true })];
    expect(shown([left, right, hall(3, 4, 0, 4, 4)])).toEqual([idOf(3)]);
    // Also where all of its walls are shared: a yard inside secret wings
    const wings = [hall(4, 0, 4, 12, 4, { secret: true }), hall(5, 0, -4, 12, 4, { secret: true })];
    expect(shown([left, right, ...wings, hall(3, 4, 0, 4, 4)])).toEqual([idOf(3)]);
    expect(shown([left, right, ...wings, hall(3, 4, 0, 4, 4, { secret: true })])).toEqual([]);
  });

  it('shows a castle with secret towers at its corners, and a road that only stops in secret huts', () => {
    const towers = [[0, 0], [16, 0], [0, 16], [16, 16]].map(([x, y], index) => hall(index + 1, x, y, 4, 4, { secret: true }));
    expect(shown([...towers, hall(9, 0, 0, 20, 20)])).toEqual([idOf(9)]);
    expect(shown([towers[0], towers[1], path(9, [2, 2], [18, 2])])).toEqual([idOf(9)]);
  });

  it('hides a room that fills several secret ones, and what stands well inside', () => {
    expect(shown([...pair, hall(3, 0, 0, 8, 4)])).toEqual([]);
    expect(shown([...pair, hall(3, 1, 1, 6, 2)])).toEqual([]);
  });

  it('shows what hangs on the wall of an open room, also when a secret one lies behind it', () => {
    const torch = barrel(3, { x: 4, y: 2, width: 0.4 });
    expect(shown([pair[0], torch])).toEqual([]);
    expect(shown([pair[0], hall(2, 4, 0, 4, 4), torch])).toEqual([idOf(2), idOf(3)]);
    // One that reaches further in waits for a DM
    expect(shown([pair[0], hall(2, 4, 0, 4, 4), { ...torch, width: 1 }])).toEqual([idOf(2)]);
  });

  const dab = (id: number, x: number, width: number): StrokePart => ({ id: idOf(id), kind: 'stroke', order: 0, material: 'grass@1', points: [{ x, y: 2 }], width, opacity: 100, soft: 0 });

  it('shows a broad stroke that only starts in a secret room, and hides the floor painted a little past its wall', () => {
    expect(shown([pair[0], dab(3, 2, 30), dab(4, 2, 4.8)])).toEqual([idOf(3)]);
    expect(reachingIntoSecret([pair[0], dab(3, 2, 30)]).map((part) => part.id)).toEqual([idOf(3)]);
  });

  it('names what is hidden with a secret room although it touches its wall', () => {
    const parts = [pair[0], dab(3, 2, 4.8), dab(4, 2, 2), barrel(5, { x: 4, y: 2 }), barrel(6, { x: 2, y: 2 }), hall(7, 0, 0, 2, 2), hall(8, 1, 1, 2, 2), hall(9, 4, 0, 4, 4)];
    expect(hiddenWithSecret(parts.filter((part) => part.id !== idOf(9))).map((part) => part.id)).toEqual([3, 7].map(idOf));
    expect(heldBack(parts).map(({ part }) => part.id)).toEqual([idOf(5)]);
    expect(hiddenWithSecret(parts).map((part) => part.id)).toEqual([3, 7].map(idOf));
  });

  const floor = (id: number, outline: Outline): DrawingPart => ({ id: idOf(id), kind: 'area', order: 0, material: 'planks@1', outline, soft: 0 });
  const vault = hall(1, 0, 0, 10, 10, { secret: true });
  const named = (list: DrawingPart[]) => list.map((part) => part.id);

  it.each([0.1, 0.3, 0.5])('hides the floor of a secret room drawn %s cells too large, and names it', (more) => {
    const outline = box(-more, -more, 10 + 2 * more, 10 + 2 * more);
    for (const large of [floor(3, outline), room(3, { outline })]) {
      expect(shown([vault, large])).toEqual([]);
      expect(named(hiddenWithSecret([vault, large]))).toEqual([idOf(3)]);
    }
    const tower: Outline = { shape: 'oval', x: 0, y: 0, width: 6, height: 6, turn: 0 };
    const round = [room(1, { outline: tower, secret: true }), floor(3, { ...tower, width: 6 + 2 * more, height: 6 + 2 * more })];
    expect(shown(round)).toEqual([]);
    expect(named(hiddenWithSecret(round))).toEqual([idOf(3)]);
  });

  /** A passage around a corner, `out` cells larger than its room */
  const corner = (out: number): Outline => ({ shape: 'corners', corners: [[-out, -out], [20 + out, -out], [20 + out, 1 + out], [1 + out, 1 + out], [1 + out, 20 + out], [-out, 20 + out]].map(([x, y]) => ({ x, y })) });

  it.each([0.1, 0.3, 0.5, 0.7, 1])('never shows a floor %s cells larger than a secret passage without naming it', (more) => {
    const straight = box(0, 0, 1, 20);
    for (const [passage, large] of [[straight, box(-more, -more, 1 + 2 * more, 20 + 2 * more)], [corner(0), corner(more)], [box(0, 0, 10, 10), box(-more, -more, 10 + 2 * more, 10 + 2 * more)]]) {
      for (const part of [floor(3, large), room(3, { outline: large })]) {
        const parts = [room(1, { outline: passage, secret: true }), part];
        expect([...named(reachingIntoSecret(parts)), ...named(hiddenWithSecret(parts))]).toEqual([idOf(3)]);
      }
    }
  });

  it('hides the floor of a secret passage around a corner', () => {
    expect(shown([room(1, { outline: corner(0), secret: true }), floor(3, corner(0.3))])).toEqual([]);
  });

  it('shows a meadow around a secret room without a word, and what only stands close to one', () => {
    const parts = [vault, floor(3, box(-20, -20, 50, 50)), floor(4, box(10, 0, 0.4, 10)), hall(5, 0, 10, 10, 0.5)];
    expect(shown(parts)).toEqual([3, 4, 5].map(idOf));
    expect(reachingIntoSecret(parts)).toEqual([]);
    expect(hiddenWithSecret(parts)).toEqual([]);
    // A narrow passage between two secret rooms, and a castle around both
    const [wing, passage, castle] = [hall(2, 10.6, 0, 10, 10, { secret: true }), hall(6, 10, 0, 0.6, 10), hall(7, 0, 0, 20.6, 10)];
    expect(shown([vault, wing, passage])).toEqual([idOf(6)]);
    expect(shown([vault, hall(2, 12, 0, 10, 10, { secret: true }), { ...castle, outline: box(-0.3, -0.3, 22.6, 10.6) }])).toEqual([idOf(7)]);
  });

  it.each([0.3, 0.5, 1])('names the way out of a secret passage %s cells wide', (width) => {
    const passage = hall(1, 0, 0, 10, width, { secret: true });
    expect(named(reachingIntoSecret([passage, path(3, [5, width / 2], [14, width / 2])]))).toEqual([idOf(3)]);
  });

  it('names the way a quarter cell beside the wall', () => {
    expect(named(reachingIntoSecret([vault, path(3, [5, 0.25], [14, 0.25])]))).toEqual([idOf(3)]);
  });

  it('names an object on the wall between a secret passage and an open hall', () => {
    const parts = [hall(1, 0, 0, 1, 10, { secret: true }), hall(2, 1, 0, 9, 10), barrel(3, { x: 1, y: 5, width: 0.1, height: 0.1 })];
    expect(shown(parts)).toEqual([idOf(2), idOf(3)]);
    expect(named(reachingIntoSecret(parts))).toEqual([idOf(3)]);
  });

  it('names open doors in a wall that a secret room stands behind', () => {
    const door = (id: number, wall: number, change = {}) => ({ id: idOf(id), kind: 'door' as const, wall, at: 0.5, width: 1, ...change });
    // The left wall is shared with the secret room
    const open = hall(3, 4, 0, 4, 4, { openings: [door(21, 3), door(22, 1), door(23, 3, { at: 0.2, secret: true })] });
    expect(doorsIntoSecret([pair[0], open]).map(({ room, opening }) => [room.id, opening.id])).toEqual([[idOf(3), idOf(21)]]);
    expect(doorsIntoSecret([open])).toEqual([]);
  });
});

describe('places, objects and texts at a hidden room', () => {
  // From 10,5 to 14,8
  const secret = room(1, { secret: true });
  const label = (number: number, x: number, y: number, text = 'Secret passage'): DrawingPart => ({ id: idOf(number), kind: 'label', order: 0, text, x, y, size: 1, turn: 0 });
  const named = (parts: DrawingPart[]) => heldBack(parts).map(({ part, shown: on }) => [part.id, on]);

  it('are missing when they only reach in, and are named', () => {
    const parts = [secret, barrel(2, { x: 14.4, y: 6, width: 2, height: 1 }), label(3, 16, 6), label(4, 25, 6), barrel(5, { x: 14.3, y: 7 })];
    expect(shown(parts)).toEqual([idOf(5), idOf(4)]);
    expect(named(parts)).toEqual([[idOf(2), false], [idOf(3), false]]);
  });

  it('are not named when they stand well inside, but their places are', () => {
    const inside: DrawingPart[] = [secret, barrel(2, { x: 12, y: 6 }), { id: idOf(3), kind: 'place', order: 0, nodeId: 'vault', x: 12, y: 6 }];
    expect(named(inside)).toEqual([[idOf(3), false]]);
    expect(shown(inside)).toEqual([]);
  });

  it('show when a DM says so, without the painter learning why', () => {
    const parts = [secret, barrel(2, { x: 12, y: 6, shownIn: [idOf(1)] })];
    expect(named(parts)).toEqual([[idOf(2), true]]);
    expect(pictureParts(parts)).toEqual([barrel(2, { x: 12, y: 6 })]);
    // One more hidden room around it asks anew
    expect(shown([...parts, room(6, { secret: true })])).toEqual([]);
  });

  it('stay hidden when they are marked so themselves', () => {
    const parts = [secret, barrel(2, { x: 12, y: 6, secret: true, shownIn: [idOf(1)] })];
    expect([shown(parts), named(parts)]).toEqual([[], []]);
  });
});
