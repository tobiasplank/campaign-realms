import { describe, expect, it } from 'vitest';
import { parseMap, type MapPayload } from '../map';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const file = (n: number, tiles: number) => ({ path: `${id(1)}/${id(n)}.bin`, lengths: Array.from({ length: tiles }, () => 4000) });
const map: MapPayload = {
  v: 1,
  title: 'Old mill',
  folder: '',
  placeId: id(9),
  // 1300 x 600: 6 tiles, 2 tiles, 1 tile
  picture: { width: 1300, height: 600, key: `${'A'.repeat(43)}=`, files: [file(2, 6), file(3, 2), file(4, 1)] },
  grid: { shape: 'square', size: 70.5, originX: 12, originY: -4, color: 'gold', opacity: 80, shown: true },
  cell: { value: 5, unit: 'ft' },
  north: 0,
  links: [{ id: id(5), x: 100, y: 20.5, mapId: id(6), label: 'Cellar' }],
};
const picture = (change: object) => ({ ...map, picture: { ...map.picture, ...change } });

describe('parseMap', () => {
  it('reads a full map and one without place, grid, scale and links', () => {
    expect(parseMap(structuredClone(map))).toEqual(map);
    const bare = { ...map, placeId: null, grid: null, cell: null, links: [] };
    expect(parseMap(bare)).toEqual(bare);
  });

  it.each([
    ['unknown key', { ...map, secret: 1 }],
    ['other version', { ...map, v: 2 }],
    ['no title', { ...map, title: ' ' }],
    ['no picture', { ...map, picture: null }],
    ['too large', picture({ width: 8193 })],
    ['short key', picture({ key: 'AAAA' })],
    ['missing file', picture({ files: map.picture.files.slice(1) })],
    ['wrong number of tiles', picture({ files: [file(2, 5), file(3, 2), file(4, 1)] })],
    ['a file twice', picture({ files: [file(2, 6), file(2, 2), file(4, 1)] })],
    ['foreign path', picture({ files: [{ ...file(2, 6), path: '../x.bin' }, file(3, 2), file(4, 1)] })],
    ['empty tile', picture({ files: [file(2, 6), file(3, 2), { ...file(4, 1), lengths: [28] }] })],
    ['tiny cells', { ...map, grid: { ...map.grid, size: 1 } }],
    ['unknown shape', { ...map, grid: { ...map.grid, shape: 'circle' } }],
    ['grid without a field', { ...map, grid: { shape: 'square', size: 70 } }],
    ['scale of nothing', { ...map, cell: { value: 0, unit: 'ft' } }],
    ['north past a full turn', { ...map, north: 360 }],
    ['link outside the map', { ...map, links: [{ ...map.links[0], x: 1301 }] }],
    ['the same link twice', { ...map, links: [map.links[0], map.links[0]] }],
  ])('refuses %s', (_name, value) => {
    expect(parseMap(value)).toBeNull();
  });
});
