import { describe, expect, it } from 'vitest';
import { FIRST_OPTIONS, NO_DRAFT, openHand, type ToolName, type ToolOptions } from '../hand';
import { parsePart, type DrawingPart } from '../parts';
import { snappedTo } from '../measures';
import type { Picked } from '../shapes';
import { idOf, room } from './examples';

/** A hand with a drawing behind it, as the editor holds one */
function desk(tool: ToolName, change: Partial<ToolOptions> = {}, first: DrawingPart[] = []) {
  const state = { tool, options: { ...FIRST_OPTIONS, ...change }, parts: first, picked: null as Picked | null, steps: 0, full: 0, taken: new Set<string>() };
  let next = 50;
  const hand = openHand({
    tool: () => state.tool,
    options: () => state.options,
    parts: () => state.parts,
    onGrid: (point) => snappedTo('square', point),
    taken: (id) => state.taken.has(id),
    chosen: () => state.picked,
    reach: () => 0.15,
    pixel: () => 0.015,
    metres: () => 1.5,
    nameSize: () => 0.5,
    nameOf: () => 'Lindau',
    random: () => 0.25,
    id: () => idOf(next++),
    done: (changed, removed) => {
      state.steps += 1;
      const ids = new Set([...removed, ...changed.map(({ id }) => id)]);
      state.parts = [...state.parts.filter(({ id }) => !ids.has(id)), ...changed];
    },
    picked: (picked) => void (state.picked = picked),
    drawn: () => {},
    full: () => void (state.full += 1),
  });
  const drag = (...way: [number, number][]) => {
    const [from, ...rest] = way.map(([x, y]) => ({ x, y }));
    hand.down(from);
    for (const point of rest) hand.move([point]);
    hand.up();
  };
  const click = (...way: [number, number][]) => way.forEach(([x, y]) => (hand.down({ x, y }), hand.up()));
  return { state, hand, drag, click };
}
/** What goes out has to be readable by everyone who loads the drawing */
const readable = (parts: readonly DrawingPart[]) => parts.every((part) => parsePart(JSON.parse(JSON.stringify(part))) !== null);
const roomShape = (shape: ToolOptions['room']['shape']) => ({ room: { ...FIRST_OPTIONS.room, shape } });

describe('the tools of the drawing editor', () => {
  it('keeps what somebody else stored of a part while it was pulled at', () => {
    const { state, hand } = desk('select', {}, [room(1)]);
    const was = state.parts[0];
    if (was.kind !== 'room') throw new Error('no room');
    hand.down({ x: 12, y: 6 });
    hand.move([{ x: 15, y: 9 }]);
    state.parts = [{ ...was, name: 'Cellar' }];
    hand.up();
    const now = state.parts.find(({ id }) => id === was.id);
    expect(now).toMatchObject({ name: 'Cellar' });
    expect(now?.kind === 'room' && now.outline).not.toEqual(was.outline);
    // Deleted meanwhile: it doesn't come back
    hand.down({ x: 15, y: 9 });
    hand.move([{ x: 16, y: 9 }]);
    state.parts = [];
    hand.up();
    expect(state.parts).toEqual([]);
  });

  it('keeps a door somebody else set while the room was pulled larger', () => {
    const { state, hand } = desk('select', {}, [room(1)]);
    const was = state.parts[0];
    if (was.kind !== 'room') throw new Error('no room');
    state.picked = { id: was.id };
    hand.down({ x: 14, y: 8 });
    hand.move([{ x: 16, y: 10 }]);
    const door = { id: idOf(77), kind: 'door' as const, wall: 0, at: 0.5, width: 1 };
    state.parts = [{ ...was, openings: [door] }];
    hand.up();
    const now = state.parts[0];
    expect(now).toMatchObject({ openings: [door] });
    expect(now.kind === 'room' && now.outline).not.toEqual(was.outline);
  });

  it('leaves alone what somebody else holds, but still tells that it was meant', () => {
    const moving = desk('select', {}, [room(1)]);
    moving.state.taken.add(idOf(1));
    moving.drag([12, 6], [15, 9]);
    expect([moving.state.picked?.id, moving.state.steps]).toEqual([idOf(1), 0]);
    const door = desk('door', {}, [room(1)]);
    door.state.taken.add(idOf(1));
    door.click([12, 5]);
    expect(door.state.steps).toBe(0);
    door.state.taken.clear();
    door.click([12, 5]);
    expect(door.state.steps).toBe(1);
  });

  it('knows what is begun and would be lost', () => {
    const path = desk('path');
    path.hand.hover({ x: 1, y: 1 });
    expect(path.hand.begun()).toBe(false);
    path.hand.down({ x: 1, y: 1 });
    expect(path.hand.begun()).toBe(true);
    path.hand.move([{ x: 3, y: 1 }]);
    path.hand.up();
    expect([path.hand.begun(), path.state.steps]).toEqual([false, 1]);
    const wall = desk('wall');
    wall.click([1, 1]);
    // Between two corners nothing is pressed
    expect(wall.hand.begun()).toBe(true);
    wall.hand.cancel();
    expect(wall.hand.begun()).toBe(false);
    // Picking is no change, moving is one
    const { hand, state } = desk('select', {}, path.state.parts);
    hand.down({ x: 2, y: 1 });
    expect([state.picked !== null, hand.begun()]).toEqual([true, false]);
    hand.move([{ x: 4, y: 3 }]);
    expect(hand.begun()).toBe(true);
    hand.up();
    expect(hand.begun()).toBe(false);
  });

  it('keeps a wall or polygon that is one already when the tool changes', () => {
    const wall = desk('wall');
    wall.click([1, 1]);
    wall.hand.leave();
    expect([wall.state.steps, wall.hand.begun()]).toEqual([0, false]);
    wall.click([1, 1], [5, 1]);
    wall.hand.hover({ x: 7, y: 7 });
    wall.hand.leave();
    expect([wall.state.steps, wall.hand.begun()]).toEqual([1, false]);
    expect(wall.state.parts.at(-1)).toMatchObject({ kind: 'line', line: 'wall', points: [{ x: 1, y: 1 }, { x: 5, y: 1 }] });
    const room = desk('room', roomShape('polygon'));
    room.click([1, 1], [5, 1]);
    room.hand.leave();
    expect(room.state.steps).toBe(0);
    room.click([1, 1], [5, 1], [5, 5]);
    room.hand.leave();
    expect(room.state.parts.at(-1)).toMatchObject({ kind: 'room' });
    // A stroke whose end is missing isn't one
    const path = desk('path');
    path.hand.down({ x: 1, y: 1 });
    path.hand.leave();
    expect([path.state.steps, path.hand.begun()]).toEqual([0, false]);
  });

  it('draws a room on the lines of the grid', () => {
    const { state, hand, drag } = desk('room');
    hand.down({ x: 2.2, y: 2.9 });
    hand.move([{ x: 6.1, y: 5.8 }]);
    expect(hand.draft()).toMatchObject({ measure: { width: 4, height: 3 } });
    expect(state.parts).toEqual([]);
    hand.up();
    expect(state.parts).toMatchObject([{ kind: 'room', wall: 'stone@1', floor: 'planks@1', outline: { shape: 'corners' } }]);
    expect(hand.draft()).toBe(NO_DRAFT);
    // Without a size there is no room
    drag([1, 1], [1.2, 1.2]);
    expect(state.steps).toBe(1);
    expect(readable(state.parts)).toBe(true);
  });

  it('draws a circle as wide as it is high, an oval as it is pulled', () => {
    const circle = desk('room', roomShape('circle'));
    circle.drag([2, 2], [8, 5]);
    const oval = desk('room', roomShape('oval'));
    oval.drag([2, 2], [8, 5]);
    const [round, long] = [circle.state.parts[0], oval.state.parts[0]].map((part) => ('outline' in part && part.outline.shape === 'oval' ? [part.outline.width, part.outline.height] : []));
    expect(round[0]).toBe(round[1]);
    expect(long).toEqual([6, 3]);
  });

  it('sets a wall corner by corner, takes one back and ends at the last', () => {
    const { state, hand, click } = desk('wall');
    click([1, 1], [5, 1], [5, 4]);
    expect(hand.back()).toBe(true);
    click([5, 3], [5, 3]);
    expect(state.parts).toMatchObject([{ kind: 'line', line: 'wall', points: [{ x: 1, y: 1 }, { x: 5, y: 1 }, { x: 5, y: 3 }] }]);
    // One corner alone is no wall
    click([9, 9]);
    expect(hand.finish()).toBe(true);
    expect(state.steps).toBe(1);
  });

  it('closes a wall and a polygon at the first corner', () => {
    const corners: [number, number][] = [[1, 1], [5, 1], [5, 4], [1, 1]];
    const wall = desk('wall');
    wall.click(...corners);
    expect(wall.state.parts).toMatchObject([{ points: [{ x: 1, y: 1 }, { x: 5, y: 1 }, { x: 5, y: 4 }, { x: 1, y: 1 }] }]);
    const polygon = desk('room', roomShape('polygon'));
    polygon.click(...corners);
    expect(polygon.state.parts).toMatchObject([{ kind: 'room', outline: { corners: [{}, {}, {}] } }]);
  });

  it('puts a door into the wall it is held at, and none beside it', () => {
    const { state, hand, click } = desk('door', {}, [room(1)]);
    hand.hover({ x: 12, y: 5.1 });
    expect(hand.draft().opening?.opening.kind).toBe('door');
    click([12, 5.1], [30, 30]);
    expect(state.steps).toBe(1);
    expect(state.parts).toMatchObject([{ kind: 'room', openings: expect.arrayContaining([expect.objectContaining({ kind: 'door', width: 1 })]) }]);
  });

  it('paints ground and paths as the hand goes, a long way as several strokes', () => {
    const ground = desk('ground');
    ground.drag([1, 1], [3, 1.4], [6, 1]);
    expect(ground.state.parts).toMatchObject([{ kind: 'stroke', material: 'earth@1', width: 3 }]);
    const path = desk('path');
    // A click leaves a spot
    path.click([4, 4]);
    expect(path.state.parts).toMatchObject([{ kind: 'line', line: 'path' }]);
    expect(readable([...ground.state.parts, ...path.state.parts])).toBe(true);
    const long = desk('ground', { ground: { ...FIRST_OPTIONS.ground, width: 0.5 } });
    long.drag(...Array.from({ length: 3000 }, (_, index): [number, number] => [20 + 15 * Math.cos(index), 15 + 12 * Math.sin(index)]));
    expect(long.state.parts.length).toBeGreaterThan(1);
    expect(readable(long.state.parts)).toBe(true);
  });

  it('draws a river as a line and a lake along its shore, both can be picked', () => {
    const river = desk('water');
    river.drag([1, 1], [4, 2], [8, 1]);
    expect(river.state.parts).toMatchObject([{ kind: 'line', line: 'river', material: 'water@1', width: 3 }]);
    const lake = desk('water', { water: { way: 'lake', material: 'marsh@1', width: 3 } });
    lake.drag([2, 2], [8, 2], [8, 7], [2, 7]);
    expect(lake.state.parts).toMatchObject([{ kind: 'area', material: 'marsh@1', soft: 0 }]);
    expect(readable([...river.state.parts, ...lake.state.parts])).toBe(true);
    lake.state.tool = 'select';
    lake.click([5, 5]);
    expect(lake.state.picked).toEqual({ id: lake.state.parts[0].id });
  });

  it('rubs out ground, but neither rooms nor what is locked', () => {
    const { state, drag } = desk('ground');
    drag([1, 1], [9, 1]);
    const [stroke] = state.parts;
    state.parts = [stroke, { ...stroke, id: idOf(9), locked: true }, room(1, { outline: { shape: 'corners', corners: [{ x: 0, y: 0 }, { x: 9, y: 0 }, { x: 9, y: 4 }] } })];
    state.tool = 'erase';
    drag([5, 0], [5, 3]);
    expect(state.parts.filter((part) => 'cuts' in part && part.cuts?.length)).toMatchObject([{ id: stroke.id }]);
    expect(state.parts).toHaveLength(3);
    // Rubbed out as a whole it is gone
    state.options = { ...state.options, erase: { width: 8, soft: 0 } };
    drag([-1, 1], [11, 1]);
    expect(state.parts.map(({ id }) => id)).not.toContain(stroke.id);
  });

  it('picks and moves in whole cells, locked things only picks', () => {
    const { state, drag } = desk('select', {}, [room(1)]);
    const corner = () => state.parts.map((part) => part.kind === 'room' && part.outline.shape === 'corners' && part.outline.corners[0]);
    drag([12, 6], [14.2, 6.9]);
    expect(state.picked).toEqual({ id: idOf(1) });
    expect(corner()).toEqual([{ x: 12, y: 6 }]);
    state.parts = [room(1, { locked: true })];
    state.picked = null;
    drag([12, 6], [16, 8]);
    expect(state.picked).toEqual({ id: idOf(1) });
    expect(corner()).toEqual([{ x: 10, y: 5 }]);
    // A click beside everything lets go and leaves the point to the camera
    expect(desk('select').hand.down({ x: 1, y: 1 })).toBe(false);
  });

  it('pulls a picked room at its corner, and a wall at one of its points', () => {
    const { state, drag, click } = desk('select', {}, [room(1)]);
    // Not picked yet, the corner moves all of it
    click([12, 6]);
    drag([14.05, 8.05], [16.2, 9.1]);
    expect(state.parts).toMatchObject([{ outline: { corners: [{ x: 10, y: 5 }, { x: 16, y: 5 }, { x: 16, y: 9 }, { x: 10, y: 9 }] } }]);
    expect(state.steps).toBe(1);
    // Back to nothing is no step
    drag([16, 9], [10, 5]);
    expect(state.steps).toBe(1);
    state.parts = [{ id: idOf(2), kind: 'line', order: 0, line: 'wall', material: 'stone@1', points: [{ x: 1, y: 1 }, { x: 5, y: 1 }], width: 0.32 }];
    click([3, 1]);
    drag([5, 1], [5, 4]);
    expect(state.parts).toMatchObject([{ points: [{ x: 1, y: 1 }, { x: 5, y: 4 }] }]);
  });

  it('forgets what is called off', () => {
    const { state, hand } = desk('room');
    hand.down({ x: 1, y: 1 });
    hand.move([{ x: 5, y: 5 }]);
    expect(hand.cancel()).toBe(true);
    hand.up();
    expect([state.steps, hand.cancel()]).toEqual([0, false]);
  });
});

describe('the tool for places', () => {
  it('puts a place once and moves one that stands there already', () => {
    const { state, hand, click } = desk('place', { place: { nodeId: idOf(90) } });
    hand.hover({ x: 3.337, y: 4 });
    expect(hand.draft().ghost).toMatchObject({ kind: 'place', x: 3.34, y: 4 });
    click([3, 4], [7.5, 8]);
    expect(state.parts).toMatchObject([{ kind: 'place', nodeId: idOf(90), x: 7.5, y: 8 }]);
    expect(readable(state.parts)).toBe(true);
    const none = desk('place');
    none.click([3, 4]);
    expect(none.state.parts).toEqual([]);
  });

  it('picks a place by its name and moves it freely', () => {
    const { state, drag } = desk('select', {}, [{ kind: 'place', id: idOf(1), order: 0, nodeId: idOf(90), x: 5, y: 5 }]);
    drag([5.4, 5.7], [6.6, 5.9]);
    expect(state.picked).toEqual({ id: idOf(1) });
    expect(state.parts[0]).toMatchObject({ x: 6.2, y: 5.2 });
  });
});
