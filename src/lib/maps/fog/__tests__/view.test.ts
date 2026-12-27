import { describe, expect, it } from 'vitest';
import { cellAt, cellCenter } from '../../grid';
import type { MapGridSettings, MapPlace } from '../../map';
import { coveredMask, withShape, type FogShape } from '../mask';
import { KEYS_MAX, parseMapView, parseViewHead, viewGrid, viewJson, viewMask, viewPlaces, type MapViewPayload, withNewKey } from '../view';
import { fogWork, type FogShift } from '../viewTiles';

const id = (value: number) => `00000000-0000-4000-8000-${String(value).padStart(12, '0')}`;
const grid: MapGridSettings = { shape: 'hex_point', size: 70.3, originX: 12.4, originY: -31, color: 'gold', opacity: 60, shown: true };
const places: MapPlace[] = [{ id: id(2), nodeId: id(12), x: 1300, y: 1200.5 }, { id: id(1), nodeId: id(11), x: 1250, y: 1250 }, { id: id(3), nodeId: id(13), x: 40, y: 40 }];
const hall: FogShape = { kind: 'round', from: { x: 1100, y: 1050 }, to: { x: 1500, y: 1450 } };

/** All a group gets of a map except the files, which are named at random */
function view(size: { width: number; height: number }, shift: FogShift, shape: FogShape, marks: MapPlace[], lines: MapGridSettings) {
  const mask = withShape(coveredMask(size), shape, true);
  const tiles = fogWork(null, mask, shift).make.map(({ tile }) => tile);
  const seen = viewMask(mask, shift);
  if (!seen) throw new Error('nothing seen');
  return { tiles, mask: seen, grid: viewGrid(lines, shift), places: viewPlaces(marks, mask, shift) };
}

describe('view of a group', () => {
  it('is the same for two maps that differ only in what is hidden', () => {
    // The second map is larger, reaches two tiles further left and up, and has more hidden places
    const move = 1024;
    const [first, second] = [
      view({ width: 1700, height: 1600 }, { x: 9, y: 9 }, hall, places, grid),
      view(
        { width: 8192, height: 7000 },
        { x: 7, y: 7 },
        { ...hall, from: { x: 1100 + move, y: 1050 + move }, to: { x: 1500 + move, y: 1450 + move } },
        [...places.slice(0, 2).map((place) => ({ ...place, x: place.x + move, y: place.y + move })), { id: id(4), nodeId: id(14), x: 7000, y: 100 }, { id: id(5), nodeId: id(15), x: 30, y: 6000 }],
        { ...grid, originX: grid.originX + move, originY: grid.originY + move },
      ),
    ];
    expect(second).toEqual(first);
  });

  it('shows only places in the seen area, in the order of their ids', () => {
    const { places: seen } = view({ width: 1700, height: 1600 }, { x: 1, y: 2 }, hall, places, grid);
    expect(seen).toEqual([{ id: id(1), nodeId: id(11), x: 1762, y: 2274 }, { id: id(2), nodeId: id(12), x: 1812, y: 2224.5 }]);
  });

  it('keeps the grid where it lies on the picture', () => {
    const moved = viewGrid(grid, { x: 3, y: 5 });
    const center = cellCenter(grid, cellAt(grid, { x: 900, y: 700 }));
    const there = cellCenter(moved, cellAt(moved, { x: 900 + 1536, y: 700 + 2560 }));
    // Three digits of the origin are kept, so nothing moves by more than a hair
    expect(Math.hypot(there.x - center.x - 1536, there.y - center.y - 2560)).toBeLessThan(0.01);
    expect(Math.hypot(moved.originX, moved.originY)).toBeLessThan(grid.size);
  });

  it('is nothing while nothing is seen', () => {
    expect(viewMask(coveredMask({ width: 500, height: 500 }), { x: 0, y: 0 })).toBeNull();
  });
});

describe('stored view', () => {
  const path = (value: number) => `${id(90)}/${id(value)}.bin`;
  const { mask, ...rest } = view({ width: 1700, height: 1600 }, { x: 63, y: 63 }, hall, places, grid);
  const payload: MapViewPayload = {
    v: 1,
    sheet: id(70),
    title: 'Old mill',
    look: 'clouds',
    mask,
    grid: rest.grid,
    cell: { value: 5, unit: 'ft' },
    north: 90,
    places: rest.places,
    files: [{ path: path(1), key: 0, tiles: rest.tiles.map((tile) => ({ ...tile, length: 900 })) }],
  };
  const stored = JSON.parse(JSON.stringify(viewJson(payload)));

  it('comes back as it was, also without a confirmed title', () => {
    expect(parseMapView(stored)).toEqual(payload);
    expect(parseMapView({ ...stored, look: 'parchment' })?.look).toBe('parchment');
    expect(parseMapView({ ...stored, grid: null, cell: null, places: [] })).not.toBeNull();
  });

  const file = stored.files[0];
  it.each([
    ['an unknown key', { ...stored, size: 8192 }],
    ['no title at all', { ...stored, title: undefined }],
    ['an empty title', { ...stored, title: ' ' }],
    ['no title of its own', { ...stored, title: null }],
    ['a look nobody knows', { ...stored, look: 'black' }],
    ['a mask of another size', { ...stored, mask: { ...stored.mask, rows: 1 } }],
    ['a mask larger than any map', { ...stored, mask: { ...stored.mask, columns: 1025 } }],
    ['a tile twice', { ...stored, files: [file, { ...file, path: path(2) }] }],
    ['a file twice', { ...stored, files: [file, { ...file, tiles: [[1, 0, 0, 900]] }] }],
    ['an empty file', { ...stored, files: [{ ...file, tiles: [] }] }],
    ['a tile without a length', { ...stored, files: [{ ...file, tiles: [[0, 1, 1]] }] }],
    ['a path elsewhere', { ...stored, files: [{ ...file, path: '../x.bin' }] }],
    ['a full turn', { ...stored, north: 360 }],
    ['a broken grid', { ...stored, grid: { ...stored.grid, size: 0 } }],
  ])('refuses %s', (_, value) => expect(parseMapView(JSON.parse(JSON.stringify(value)))).toBeNull());

  it('has a head with keys of its own', () => {
    const [one, two] = ['A', 'B'].map((letter) => `${letter.repeat(43)}=`);
    expect(parseViewHead({ v: 1, first: 3, keys: [one, two] })).toEqual({ v: 1, first: 3, keys: [one, two] });
    for (const wrong of [{ first: -1 }, { first: undefined }, { keys: [] }, { keys: [one, one] }, { keys: ['short'] }, { mapId: id(7) }, { v: 2 }, { group: 'p:1' }]) expect(parseViewHead({ v: 1, first: 0, keys: [one], ...wrong })).toBeNull();
  });

  it('lets go of keys no picture uses, and always takes a new one', () => {
    expect(withNewKey({ v: 1, first: 0, keys: ['a', 'b', 'c'] }, 0, 'd')).toEqual({ v: 1, first: 0, keys: ['a', 'b', 'c', 'd'] });
    expect(withNewKey({ v: 1, first: 4, keys: ['a', 'b', 'c'] }, 5, 'd')).toEqual({ v: 1, first: 5, keys: ['b', 'c', 'd'] });
    // The last one stays for a save under way
    expect(withNewKey({ v: 1, first: 4, keys: ['a', 'b', 'c'] }, 99, 'd')).toEqual({ v: 1, first: 6, keys: ['c', 'd'] });
    const many = Array.from({ length: KEYS_MAX }, (_, index) => `k${index}`);
    const full = withNewKey({ v: 1, first: 0, keys: many }, 0, 'new');
    expect([full.first, full.keys.length, full.keys[0], full.keys.at(-1)]).toEqual([0, KEYS_MAX, 'k0', 'new']);
  });
});
