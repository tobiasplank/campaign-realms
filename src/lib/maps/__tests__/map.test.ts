import { describe, expect, it } from 'vitest';
import { MAX_PADDED_CONTENT_BYTES } from '../../crypto/padding';
import { HIDDEN_LIMITS, MAP_LIMITS, parseMap, parseMapSecret, type MapPayload, type MapSecretPayload } from '../map';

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
const place = { id: id(7), x: 1300, y: 0, nodeId: id(8) };
const picture = (change: object) => ({ ...map, picture: { ...map.picture, ...change } });

describe('parseMap', () => {
  it('reads a full map and one without place, grid, scale and links', () => {
    expect(parseMap(structuredClone(map))).toEqual(map);
    const bare = { ...map, placeId: null, grid: null, cell: null, links: [] };
    expect(parseMap(bare)).toEqual(bare);
  });

  it('reads places, and keeps no empty list of them', () => {
    expect(parseMap({ ...map, places: [place] })).toEqual({ ...map, places: [place] });
    expect(parseMap({ ...map, places: [] })).toEqual(map);
  });

  it('reads who sees it, when not everyone does', () => {
    expect(parseMap({ ...map, audience: `c:${id(3)}` })).toEqual({ ...map, audience: `c:${id(3)}` });
  });

  it.each([
    ['unknown key', { ...map, secret: 1 }],
    ['audience of nobody', { ...map, audience: '' }],
    ['unknown audience', { ...map, audience: 'everyone' }],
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
    ['cells far from even', { ...map, grid: { ...map.grid, stretch: 1.3 } }],
    ['dashes said no to', { ...map, grid: { ...map.grid, dashed: false } }],
    ['diagonals said no to', { ...map, grid: { ...map.grid, exact: false } }],
    ['unknown shape', { ...map, grid: { ...map.grid, shape: 'circle' } }],
    ['grid without a field', { ...map, grid: { shape: 'square', size: 70 } }],
    ['scale of nothing', { ...map, cell: { value: 0, unit: 'ft' } }],
    ['north past a full turn', { ...map, north: 360 }],
    ['link outside the map', { ...map, links: [{ ...map.links[0], x: 1301 }] }],
    ['place outside the map', { ...map, places: [{ ...place, y: -1 }] }],
    ['the same place twice', { ...map, places: [place, { ...place, id: id(20) }] }],
    ['place with a name', { ...map, places: [{ ...place, name: 'Mill' }] }],
    ['too many places', { ...map, places: Array.from({ length: 301 }, (_, n) => ({ ...place, id: id(1000 + n), nodeId: id(2000 + n) })) }],
    ['the same link twice', { ...map, links: [map.links[0], map.links[0]] }],
  ])('refuses %s', (_name, value) => {
    expect(parseMap(value)).toBeNull();
  });
});

describe('parseMapSecret', () => {
  const secret: MapSecretPayload = { v: 1, mapId: id(2), placeId: id(9), places: [place], links: map.links };

  it('reads hidden marks, and none', () => {
    expect(parseMapSecret(structuredClone(secret))).toEqual(secret);
    const empty = { ...secret, placeId: null, places: [], links: [] };
    expect(parseMapSecret(empty)).toEqual(empty);
  });

  it('holds every mark of a full map beside a full DM part, also in the largest tier', () => {
    const places = Array.from({ length: HIDDEN_LIMITS.places }, (_, n) => ({ id: id(1000 + n), x: 1234.123456789012, y: 4321.123456789012, nodeId: id(5000 + n) }));
    const links = Array.from({ length: HIDDEN_LIMITS.links }, (_, n) => ({ id: id(9000 + n), x: 1234.123456789012, y: 4321.123456789012, mapId: id(n), label: '\u4e00'.repeat(MAP_LIMITS.linkLabel) }));
    const full = { ...secret, places, links };
    expect(parseMapSecret(full)).toEqual(full);
    expect(new TextEncoder().encode(JSON.stringify(full)).length).toBeLessThan(MAX_PADDED_CONTENT_BYTES);
    expect(parseMapSecret({ ...full, places: [...places, { ...place, id: id(1), nodeId: id(1) }] })).toBeNull();
  });

  it.each([
    ['unknown key', { ...secret, title: 'a' }],
    ['other version', { ...secret, v: 2 }],
    ['no map', { ...secret, mapId: null }],
    ['no list of places', { ...secret, places: undefined }],
    ['a place past any map', { ...secret, places: [{ ...place, x: 9000 }] }],
    ['the same place twice', { ...secret, places: [place, { ...place, id: id(20) }] }],
  ])('refuses %s', (_name, value) => {
    expect(parseMapSecret(value)).toBeNull();
  });
});
