import { existsSync, readFileSync, statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { FIRST_OPTIONS, openHand, type ToolName, type ToolOptions } from '../hand';
import { MATERIALS } from '../materials';
import { edgeFor, naturalSize, objectOf, OBJECTS, picturesOf } from '../objects';
import { isAsset, parsePart, type DrawingPart, type ObjectPart } from '../parts';
import { cornersOf, gripsOf, pickAt, reshaped, sized, type Picked } from '../shapes';
import { idOf } from './examples';

const PIXEL = 0.01;
const table: ObjectPart = { kind: 'object', id: idOf(1), order: 0, asset: 'table@1', x: 5, y: 5, width: 4, height: 2, turn: 0 };

describe('the list of objects', () => {
  it('stands in the same order as its origins and has its files', () => {
    const origins = JSON.parse(readFileSync('scripts/maps/objects.json', 'utf8')) as { id: string }[];
    expect(origins.map(({ id }) => id)).toEqual(OBJECTS.map(({ id }) => id));
    for (const { id } of OBJECTS) {
      expect(isAsset(id)).toBe(true);
      const pictures = picturesOf(id);
      for (const edge of pictures?.edges ?? []) expect(existsSync(`public${pictures?.address(edge)}`), id).toBe(true);
      expect(statSync(`public${pictures?.address(512)}`).size).toBeLessThanOrEqual(112_640);
    }
  });

  it('shares no name with a material, because both are loaded by it', () => {
    const materials = new Set<string>(MATERIALS.map(({ id }) => id));
    expect(OBJECTS.filter(({ id }) => materials.has(id))).toEqual([]);
  });

  it('gives the smallest sharp picture, and none for what a newer version added', () => {
    expect(edgeFor([128, 512], 100)).toBe(128);
    expect(edgeFor([128, 512], 161)).toBe(512);
    expect(edgeFor([128, 512], 4000)).toBe(512);
    expect(picturesOf('dragon@1')).toBeNull();
    expect(objectOf('dragon@1')).toBeNull();
  });

  it('is as large as in the world, but never a dot on a wide map', () => {
    expect(naturalSize({ width: 3, height: 1.5 }, 1.5)).toEqual({ width: 2, height: 1 });
    const far = naturalSize({ width: 3, height: 1.5 }, 800);
    expect(far.width).toBeCloseTo(0.4);
    expect(far.height).toBeCloseTo(0.2);
  });
});

describe('objects on the map', () => {
  it('are picked as they lie, above the rooms', () => {
    const turned = { ...table, turn: 90 };
    expect(pickAt([table], { x: 6.9, y: 5 }, 0.1)).toEqual({ id: table.id });
    expect(pickAt([turned], { x: 6.9, y: 5 }, 0.1)).toBeNull();
    expect(pickAt([turned], { x: 5, y: 6.9 }, 0.1)).toEqual({ id: table.id });
    expect(cornersOf(turned)[0].x).toBeCloseTo(6);
    expect(cornersOf(turned)[0].y).toBeCloseTo(3);
  });

  it('grow at a corner with the same proportions, around their middle', () => {
    const grip = gripsOf(table, PIXEL)[2];
    const larger = reshaped(table, grip, { x: 5 + 2 * (grip.x - 5), y: 5 + 2 * (grip.y - 5) });
    expect(larger).toMatchObject({ x: 5, y: 5, width: 8, height: 4 });
    expect(reshaped(table, grip, { x: 5, y: 5 })).toBeNull();
    expect(sized(table, 200)).toBeNull();
  });

  it('turn at the grip above them, in steps on the grid and otherwise straight when it is near', () => {
    const grip = gripsOf(table, PIXEL)[4];
    expect(grip).toMatchObject({ turns: true, x: 5 });
    expect(reshaped(table, grip, { x: 9, y: 5.1 })).toMatchObject({ turn: 90 });
    expect(reshaped(table, grip, { x: 9, y: 5.5 })).toMatchObject({ turn: 97 });
    expect(reshaped(table, grip, { x: 9, y: 5.5 }, 15)).toMatchObject({ turn: 90 });
    expect(reshaped(table, grip, { x: 4.9, y: 1 })).toMatchObject({ turn: 0 });
    expect(gripsOf({ ...table, locked: true }, PIXEL)).toEqual([]);
  });
});

function desk(tool: ToolName, change: Partial<ToolOptions> = {}, parts: DrawingPart[] = []) {
  const state = { parts, picked: null as Picked | null };
  let next = 50;
  const hand = openHand({
    tool: () => tool,
    options: () => ({ ...FIRST_OPTIONS, ...change }),
    parts: () => state.parts,
    taken: () => false,
    chosen: () => state.picked,
    reach: () => 0.1,
    pixel: () => PIXEL,
    metres: () => 1.5,
    nameSize: () => 0.5,
    nameOf: () => 'Lindau',
    random: () => 0.25,
    onGrid: ({ x, y }) => ({ x: Math.round(x), y: Math.round(y) }),
    id: () => idOf(next++),
    done: (changed) => void (state.parts = [...state.parts.filter(({ id }) => !changed.some((part) => part.id === id)), ...changed]),
    picked: (picked) => void (state.picked = picked),
    drawn: () => {},
    full: () => {},
  });
  return { state, hand };
}
const object = (asset: string, change: Partial<ToolOptions['object']> = {}) => ({ object: { ...FIRST_OPTIONS.object, asset, ...change } });

describe('the tool for objects', () => {
  it('shows the object under the pointer and places it in its real size', () => {
    const { state, hand } = desk('object', object('table@1', { size: 200, turn: 45 }));
    hand.hover({ x: 3.337, y: 4 });
    expect(hand.draft().ghost).toMatchObject({ asset: 'table@1', x: 3.34, y: 4, turn: 45 });
    expect(state.parts).toEqual([]);
    hand.down({ x: 3.337, y: 4 });
    hand.up();
    expect(state.parts).toMatchObject([{ kind: 'object', width: 2.4, height: 0.88, turn: 45 }]);
    expect(parsePart(JSON.parse(JSON.stringify(state.parts[0])))).not.toBeNull();
    expect(hand.draft().ghost).toBeNull();
  });

  it('lies on the grid only when asked, and turns trees by chance', () => {
    const { state, hand } = desk('object', { ...object('oak@1'), snapObjects: true });
    hand.down({ x: 3.3, y: 4.4 });
    hand.up();
    expect(state.parts).toMatchObject([{ x: 3, y: 4, turn: 90 }]);
    const still = desk('object', object('oak@1', { vary: false }));
    still.hand.hover({ x: 1, y: 1 });
    expect(still.hand.draft().ghost).toMatchObject({ turn: 0 });
  });

  it('puts a rug under the furniture', () => {
    const { state, hand } = desk('object', object('red-rug@1'), [table]);
    hand.down({ x: 5, y: 5 });
    hand.up();
    expect(state.parts[1]).toMatchObject({ asset: 'red-rug@1', order: -1 });
  });

  it('moves an object freely although rooms lie on the grid', () => {
    const { state, hand } = desk('select', {}, [table]);
    hand.down({ x: 5, y: 5 });
    hand.move([{ x: 5.4, y: 5.2 }]);
    hand.up();
    expect(state.parts).toMatchObject([{ x: 5.4, y: 5.2 }]);
    const locked = desk('select', {}, [{ ...table, locked: true }]);
    locked.hand.down({ x: 5, y: 5 });
    locked.hand.move([{ x: 7, y: 7 }]);
    locked.hand.up();
    expect(locked.state.parts).toMatchObject([{ x: 5, y: 5 }]);
    expect(locked.state.picked).toEqual({ id: table.id });
  });
});

describe('text on the map', () => {
  it('stands where it is clicked, in the size of place names, and never empty', () => {
    const { state, hand } = desk('label', { label: { text: '  Schankraum ', size: 200, turn: 90 } });
    hand.down({ x: 3, y: 4 });
    hand.up();
    expect(state.parts).toMatchObject([{ kind: 'label', text: 'Schankraum', x: 3, y: 4, size: 1, turn: 90 }]);
    expect(parsePart(JSON.parse(JSON.stringify(state.parts[0])))).not.toBeNull();
    const empty = desk('label', { label: { text: '  ', size: 100, turn: 0 } });
    empty.hand.down({ x: 3, y: 4 });
    empty.hand.up();
    expect(empty.state.parts).toEqual([]);
  });

  it('is picked, pulled and turned like an object', () => {
    const label: DrawingPart = { kind: 'label', id: idOf(2), order: 0, text: 'Schankraum', x: 5, y: 5, size: 1, turn: 0 };
    expect(pickAt([label], { x: 7, y: 5.3 }, 0.1)).toEqual({ id: label.id });
    expect(pickAt([label], { x: 7, y: 6.5 }, 0.1)).toBeNull();
    const [corner, , , , turns] = gripsOf(label, PIXEL);
    expect(reshaped(label, corner, { x: 5 + 2 * (corner.x - 5), y: 5 + 2 * (corner.y - 5) })).toMatchObject({ size: 2 });
    expect(reshaped(label, turns, { x: 9, y: 5 })).toMatchObject({ turn: 90 });
  });
});
