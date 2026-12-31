import { describe, expect, it, vi } from 'vitest';
import { seenMaps, type OpenedView } from '../../maps/fog/views';
import type { ViewMask } from '../../maps/fog/view';
import type { MapGridSettings, MapPayload } from '../../maps/map';
import { coarsestTiles, neededTiles } from '../../maps/view/draw';
import type { PaperPiece } from '../paper';
import { forgetFile, leftFiles, rememberFile } from '../mapFiles';
import { MAP_PIECE_LIMITS, parseMapPiece, parsePart, type MapPiece } from '../mapPiece';
import { drawnArea, hiddenNews, hidesMore, newsOf, partOf, seenSheet, stateWords, wholeSheet, wordsOf, type MapSheet } from '../mapSheet';
import { parseShown } from '../piece';
import { namesForAll } from '../sheet';
import { aimed, clearTable, EMPTY_STAGE, parseStage, renewed, show } from '../stage';

const id = (n: number) => `00000000-0000-7000-8000-${String(n).padStart(12, '0')}`;
const key = (letter: string) => `${letter.repeat(43)}=`;
const image = { path: `${id(1)}/${id(2)}.bin`, key: key('A'), width: 4096, height: 3072 };
const piece: MapPiece = { type: 'map', id: id(3), at: '2026-12-31T18:00:00.000Z', image, state: id(4), title: 'The coast', places: [{ x: 0.25, y: 1, name: 'Millbrook' }], part: { x: 0.1, y: 0.2, width: 0.5, height: 0.4 } };
const NOW = new Date('2026-12-31T18:00:00.000Z');

describe('a map on the table', () => {
  it('reads what it writes, with and without its words', () => {
    const { title: _title, places: _places, part: _part, ...bare } = piece;
    for (const one of [piece, bare]) {
      expect(parseMapPiece({ ...one })).toEqual(one);
      expect(parseShown({ ...one })).toEqual(one);
      const stage = show(EMPTY_STAGE, one, null, NOW);
      expect(parseStage(JSON.parse(JSON.stringify(stage)))).toEqual(stage);
    }
  });

  it('refuses unknown fields and values out of range', () => {
    const place = { x: 0.5, y: 0.5, name: 'Mill' };
    const wrong = [{ note: 'x' }, { mapId: id(9) }, { group: 'p' }, { id: 'x' }, { at: 'today' }, { state: 'x' }, { image: { ...image, alt: 'x' } }, { image: { ...image, path: 'x' } }, { title: '' }, { title: 'x'.repeat(MAP_PIECE_LIMITS.title + 1) }, { places: [] }, { places: [{ ...place, x: 1.1 }] }, { places: [{ ...place, y: Number.NaN }] }, { places: [{ ...place, nodeId: id(9) }] }, { places: [{ ...place, name: '' }] }, { places: Array.from({ length: MAP_PIECE_LIMITS.places + 1 }, () => place) }, { part: null }];
    for (const change of wrong) expect(parseMapPiece({ ...piece, ...change }), JSON.stringify(change).slice(0, 60)).toBeNull();
    for (const part of [{ x: 0, y: 0, width: 0.001, height: 1 }, { x: 0.6, y: 0, width: 0.5, height: 1 }, { x: -0.1, y: 0, width: 0.5, height: 1 }, { x: 0, y: 0, width: 1 }, { x: 0, y: 0, width: 1, height: 1, zoom: 2 }]) expect(parsePart(part)).toBeNull();
  });

  it('never stands in "Shown today"', () => {
    const stage = show(EMPTY_STAGE, piece, null, NOW);
    expect(stage.today).toEqual([]);
    expect(JSON.stringify(clearTable(stage))).not.toContain(image.path);
  });

  it('keeps the moment and the part when it is drawn anew, and only while it still lies there', () => {
    const stage = show(EMPTY_STAGE, piece, null, NOW);
    const { part: _part, ...now } = { ...piece, at: '2026-12-31T19:00:00.000Z', state: id(5), title: 'The burnt coast' };
    expect(renewed(stage, now).shown).toEqual({ ...now, at: piece.at, part: piece.part });
    expect(renewed(stage, { ...now, id: id(6) })).toBe(stage);
    expect(renewed(EMPTY_STAGE, now)).toBe(EMPTY_STAGE);
  });

  it('takes another part only for the map that was shown at that moment', () => {
    const stage = show(EMPTY_STAGE, piece, null, NOW);
    const part = { x: 0.5, y: 0.5, width: 0.25, height: 0.25 };
    expect(aimed(stage, piece.at, part).shown).toEqual({ ...piece, part });
    expect(aimed(stage, piece.at, null).shown).not.toHaveProperty('part');
    expect(aimed(stage, piece.at, { ...piece.part! })).toBe(stage);
    expect(aimed(stage, '2026-12-31T17:00:00.000Z', part)).toBe(stage);
    const paper = show(EMPTY_STAGE, { type: 'paper', id: id(7), at: piece.at } as PaperPiece, null, NOW);
    expect(aimed(paper, piece.at, part)).toBe(paper);
  });
});

const grid: MapGridSettings = { shape: 'square', size: 64, originX: 0, originY: 0, color: 'gold', opacity: 60, shown: true };
const mapFile = `${id(20)}/${id(21)}.bin`;
const payload: MapPayload = {
  v: 1,
  title: 'The lair of the green hag',
  folder: 'Secret plans',
  placeId: id(30),
  picture: { files: [{ path: mapFile, tiles: 1 }], key: key('M'), width: 1024, height: 512 } as unknown as MapPayload['picture'],
  grid,
  cell: null,
  north: 0,
  links: [{ id: id(31), x: 1, y: 1, mapId: id(32), label: 'Trapdoor' }] as unknown as MapPayload['links'],
  places: [{ id: id(40), x: 256, y: 256, nodeId: id(50) }, { id: id(41), x: 512, y: 128, nodeId: id(51) }],
};
const node = (n: number, visibility: 'party' | 'gm' | 'selected', title: string) => ({ id: id(n), visibility, payload: { title } }) as unknown as Parameters<typeof namesForAll>[0][number];
const names = namesForAll([node(50, 'party', 'Millbrook'), node(51, 'gm', 'Vault of the hag'), node(52, 'selected', 'Smugglers')], []).world;

const mask = (columns: number, rows: number, covered: readonly number[] = []): ViewMask => ({ left: 64, top: 64, columns, rows, open: Uint8Array.from({ length: columns * rows }, (_, index) => (covered.includes(index) ? 0 : 1)) });
const viewFile = `${id(22)}/${id(23)}.bin`;
const view = (seen: ViewMask): OpenedView => ({
  id: id(60),
  first: 1,
  keys: [key('V')],
  version: 'x',
  payload: { v: 1, sheet: id(61), title: 'Old cave', look: 'clouds' as never, mask: seen, files: [{ path: viewFile, key: 1, tiles: [{ level: 0, x: 1, y: 1, length: 100 }] }], grid: { ...grid }, cell: null, north: 0, places: [{ id: id(40), x: 512 + 40, y: 512 + 40, nodeId: id(50) }, { id: id(41), x: 512 + 60, y: 512 + 60, nodeId: id(51) }] },
});
const seen = (one: ViewMask): MapSheet => seenSheet(seenMaps([view(one)])[0], names, mapFile);
const whole = (change: Partial<MapPayload> = {}, visibility: 'party' | 'gm' | 'selected' = 'party'): MapSheet => {
  const sheet = wholeSheet({ ...payload, ...change }, visibility, names);
  if (!sheet) throw new Error('nothing to show');
  return sheet;
};

describe('what of a map comes to the table', () => {
  it('names only places every member knows, and nothing else of the map', () => {
    const words = wordsOf(whole());
    expect(words).toEqual({ title: payload.title, places: [{ x: 0.25, y: 0.5, name: 'Millbrook' }] });
    const written = JSON.stringify(words);
    for (const secret of ['Vault', 'Smugglers', 'Trapdoor', payload.folder, id(30), id(32), id(40), id(41), id(50), id(51), mapFile, payload.picture.key]) expect(written).not.toContain(secret);
  });

  it('leaves the title out where not everyone may read it', () => {
    for (const visibility of ['gm', 'selected'] as const) expect(JSON.stringify(wordsOf(whole({}, visibility)))).not.toContain('hag');
  });

  it('leaves out a grid players do not see', () => {
    expect(whole({ grid: { ...grid, shown: false } }).grid).toBeNull();
  });

  it('never shows a map with fog whole', () => {
    expect(wholeSheet({ ...payload, fog: { key: key('F') } as unknown as MapPayload['fog'] }, 'party', names)).toBeNull();
  });

  it('takes of a map with fog only what the view of the group holds', () => {
    const sheet = seen(mask(32, 32));
    expect(wordsOf(sheet).title).toBe('Old cave');
    expect(wordsOf(sheet).places?.map(({ name }) => name)).toEqual(['Millbrook']);
    // Every tile that could be drawn comes from the files made for the group, never from the map's own
    for (const part of sheet.scene.parts) {
      const tiles = [...coarsestTiles(part.sheet), ...neededTiles(part.sheet, { x: -48, y: -48, scale: 1, width: 700, height: 700 }, 1)];
      const paths = tiles.map((tile) => part.source.place(tile)?.path).filter(Boolean);
      expect(new Set(paths)).toEqual(new Set([viewFile]));
      expect(part.source.keys).toEqual([key('V')]);
    }
  });

  it('puts names where they lie in the picture, also with the room the fog gets around it', () => {
    const sheet = seen(mask(32, 32));
    const { width, room } = drawnArea(sheet.scene);
    expect([width, room]).toEqual([sheet.scene.size.width + 96, 48]);
    expect(wordsOf(sheet).places?.[0].x).toBeCloseTo((40 + 48) / width, 3);
  });

  it('fits its own parser', () => {
    for (const sheet of [whole(), seen(mask(32, 32))]) expect(parseMapPiece({ type: 'map', id: id(3), at: piece.at, image, state: id(4), ...wordsOf(sheet) })).not.toBeNull();
  });
});

describe('a map that changes while it is shown', () => {
  it('has another state only when players would see something else', () => {
    const state = stateWords(whole());
    expect(stateWords(whole({ folder: 'Other', links: [], placeId: null }))).toBe(state);
    // A place only DM roles know came to it
    expect(stateWords(whole({ places: [...payload.places!, { id: id(42), x: 9, y: 9, nodeId: id(51) }] }))).toBe(state);
    expect(stateWords(whole({ title: 'Other' }))).not.toBe(state);
    expect(stateWords(whole({ places: [] }))).not.toBe(state);
    expect(stateWords(whole({}, 'gm'))).not.toBe(state);
    expect(stateWords(seen(mask(32, 32, [5])))).not.toBe(stateWords(seen(mask(32, 32))));
  });

  it('knows whether something was hidden again', () => {
    const open = seen(mask(32, 32, [5, 6]));
    expect(hidesMore(open, seen(mask(32, 32, [5])))).toBe(false);
    expect(hidesMore(open, seen(mask(32, 32, [5, 6, 7])))).toBe(true);
    expect(hidesMore(seen(mask(32, 32)), seen(mask(31, 32)))).toBe(true);
    expect(hidesMore(seen(mask(31, 32)), seen(mask(32, 32)))).toBe(false);
    expect(hidesMore(whole(), open)).toBe(true);
    expect(hidesMore(whole(), whole({ places: [] }))).toBe(true);
    expect(hidesMore(whole(), whole({}, 'gm'))).toBe(true);
    expect(hidesMore(whole({ places: [] }), whole())).toBe(false);
  });

  it('says so, and says less when the page no longer knows what it showed', () => {
    const [before, now] = [seen(mask(32, 32)), { state: 'b', sheet: seen(mask(32, 32, [1])) }];
    expect(newsOf('b', before, now)).toBeNull();
    expect(newsOf('a', before, now)).toBe('hidden');
    expect(newsOf('a', now.sheet, { state: 'b', sheet: before })).toBe('changed');
    expect(newsOf('a', null, now)).toBe('unsure');
    expect(newsOf('a', before, null)).toBe('closed');
  });

  it('tells a DM elsewhere only what everyone still sees although it is hidden', () => {
    const [before, less] = [seen(mask(32, 32)), { state: 'b', sheet: seen(mask(32, 32, [1])) }];
    expect(hiddenNews('a', before, null, less)).toBe('hidden');
    expect(hiddenNews('a', less.sheet, null, { state: 'b', sheet: before })).toBeNull();
    expect(hiddenNews('b', before, before, less)).toBeNull();
    // Shown by another page: what was hidden since this one looks
    expect(hiddenNews('a', null, before, less)).toBe('hidden');
    expect(hiddenNews('a', null, less.sheet, less)).toBeNull();
    expect(hiddenNews('a', null, null, less)).toBeNull();
    expect(hiddenNews('a', null, before, null)).toBe('closed');
    expect(hiddenNews('a', whole(), null, { state: 'b', sheet: whole({ places: [] }) })).toBe('hidden');
  });
});

describe('the part everyone looks at', () => {
  const size = { width: 4000, height: 2000 };
  it('is what lies in the window, and nothing for all of it', () => {
    expect(partOf(size, { x: 1000, y: 500, width: 1000, height: 500, scale: 0.5 })).toEqual({ x: 0.25, y: 0.25, width: 0.5, height: 0.5 });
    expect(partOf(size, { x: -100, y: -100, width: 2200, height: 1200, scale: 0.5 })).toBeUndefined();
  });
  it('always fits its parser, also at the rim and zoomed in far', () => {
    for (const [x, y, scale] of [[3990, 1995, 8], [-500, 1800, 1], [3999.9, 0, 40], [0, 0, 40]]) expect(parsePart(partOf(size, { x, y, width: 800, height: 600, scale }))).not.toBeNull();
  });
});

describe('pictures nobody deleted', () => {
  const store = () => {
    const kept = new Map<string, string>();
    return { getItem: (name: string) => kept.get(name) ?? null, setItem: (name: string, value: string) => void kept.set(name, value), removeItem: (name: string) => void kept.delete(name) };
  };
  const LATER = 11 * 60_000;
  it('are those that lie nowhere and are not just being stored', () => {
    const one = store();
    for (const path of ['a', 'b']) rememberFile(id(1), path, one, 0);
    rememberFile(id(1), 'new', one, LATER);
    rememberFile(id(2), 'elsewhere', one, 0);
    expect(leftFiles(id(1), 'b', one, LATER)).toEqual(['a']);
    forgetFile('a', one);
    expect(leftFiles(id(1), 'b', one, LATER)).toEqual([]);
  });
  it('survive broken storage', () => {
    const one = store();
    one.setItem('realm:table-map-files', '{"x":1}');
    expect(leftFiles(id(1), null, one, LATER)).toEqual([]);
    const refusing = { ...one, setItem: vi.fn(() => { throw new Error('full'); }) };
    expect(() => rememberFile(id(1), 'a', refusing, 0)).not.toThrow();
  });
});
