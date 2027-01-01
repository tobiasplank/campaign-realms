import { describe, expect, it } from 'vitest';
import { buildWorldGraph, type WorldNode } from '../../world';
import type { WorldType } from '../../world/node';
import type { MapMarks } from '../marks';
import { NO_ROADS } from '../network/roads';
import { hasWords, isMapGone, keepScenes, mapFolders, mapOfPlace, mapsAbove, personsAt, shortText, withoutPlace, withPlace } from '../overview';

const node = (id: string, type: WorldType, parentId: string | null = null): WorldNode => ({ id, visibility: 'party', updatedAt: '', payload: { v: 1, title: id, type, parentId, summary: '', wikiId: null } });
const graph = buildWorldGraph([node('Vale', 'region'), node('Mill', 'city', 'Vale'), node('Inn', 'building', 'Mill'), node('Mira', 'person', 'Inn'), node('Guild', 'organization', 'Mill')], 'en');
const map = (id: string, placeId: string | null, on: string[] = [], folder = '') => ({
  id,
  title: id,
  folder,
  marks: { placeId, places: on.map((nodeId) => ({ id: `${id}-${nodeId}`, nodeId, x: 1, y: 2 })), links: [], roads: NO_ROADS } satisfies MapMarks,
});

describe('mapFolders', () => {
  const maps = [map('zoo', null, [], 'Woods'), map('attic', null, [], 'Coast'), map('cellar', 'Mill'), map('barn', null, [], 'Woods')];

  it('puts maps without a folder last and sorts by name', () => {
    expect(mapFolders(maps, '', graph, 'en').map(({ name, maps: list }) => [name, ...list.map(({ id }) => id)])).toEqual([['Coast', 'attic'], ['Woods', 'barn', 'zoo'], ['', 'cellar']]);
  });
  it('finds every word in title, folder or place', () => {
    const found = (query: string) => mapFolders(maps, query, graph, 'en').flatMap((folder) => folder.maps.map(({ id }) => id));
    expect(found(' WOODS bar')).toEqual(['barn']);
    expect(found('mill')).toEqual(['cellar']);
    expect(found('nothing')).toEqual([]);
  });
});

describe('maps above a map', () => {
  it('follows the places upwards', () => {
    const maps = [map('world', null, ['Vale']), map('region', 'Vale', ['Mill']), map('town', 'Mill')];
    expect(mapsAbove(maps, 'town').map(({ id }) => id)).toEqual(['world', 'region']);
    expect(mapsAbove(maps, 'world')).toEqual([]);
    expect(mapsAbove(maps, 'gone')).toEqual([]);
    expect(mapOfPlace(maps, 'Mill')?.id).toBe('town');
    expect(mapOfPlace(maps, 'Inn')).toBeNull();
  });
  it('ends when maps stand on each other', () => {
    expect(mapsAbove([map('a', 'Vale', ['Mill']), map('b', 'Mill', ['Vale'])], 'a').map(({ id }) => id)).toEqual(['b']);
    expect(mapsAbove([map('a', 'Vale', ['Vale'])], 'a')).toEqual([]);
  });
});

describe('pictures of maps', () => {
  it('stay the same object until the picture changes', () => {
    const before = [{ id: 'a', version: '1', scene: { of: 'a' } }, { id: 'b', version: '1', scene: { of: 'b' } }];
    const after = [{ id: 'b', version: '2', scene: { of: 'b2' } }, { id: 'a', version: '1', scene: { of: 'a' } }];
    const kept = keepScenes(before, after);
    expect(kept.map(({ id }) => id)).toEqual(['b', 'a']);
    expect(kept[0].scene).toBe(after[0].scene);
    expect(kept[1].scene).toBe(before[0].scene);
  });
});

describe('what the window says', () => {
  it('takes two sentences and cuts long ones at a word', () => {
    expect(shortText('One.  Two!\nThree.', 'en')).toBe('One. Two!');
    expect(shortText('', 'en')).toBe('');
    const long = shortText('word '.repeat(100), 'en');
    expect(long.length).toBeLessThanOrEqual(261);
    expect(long).toMatch(/word…$/);
  });
  it('names only persons, at any depth', () => {
    expect(personsAt(graph, 'Vale').map(({ id }) => id)).toEqual(['Mira']);
    expect(personsAt(graph, 'Mira')).toEqual([]);
  });
});

describe('putting a place on a map', () => {
  it('adds it once and moves it afterwards', () => {
    const empty = map('a', null).marks;
    const once = withPlace(empty, 'Mill', { x: 1.23, y: 4 }, () => 'new');
    expect(once.places).toEqual([{ id: 'new', nodeId: 'Mill', x: 1.2, y: 4 }]);
    expect(withPlace(once, 'Mill', { x: 9, y: 9 }, () => 'other').places).toEqual([{ id: 'new', nodeId: 'Mill', x: 9, y: 9 }]);
    expect(withoutPlace(once, 'Mill').places).toEqual([]);
    expect(withoutPlace(once, 'Inn').places).toHaveLength(1);
  });
});

describe('isMapGone', () => {
  const maps = [map('barn', null)];

  it('says so of a map that is really gone, also when another one can not be opened', () => {
    expect(isMapGone('attic', maps, [])).toBe(true);
    expect(isMapGone('attic', maps, ['cellar'])).toBe(true);
    expect(isMapGone('attic', [], [])).toBe(true);
  });

  it('does not say so of a map that is there but can not be opened, of an open one or without one', () => {
    expect(isMapGone('cellar', maps, ['cellar'])).toBe(false);
    expect(isMapGone('barn', maps, ['cellar'])).toBe(false);
    expect(isMapGone(null, maps, ['cellar'])).toBe(false);
  });
});

describe('hasWords', () => {
  it('finds every word in any order, and everything without a query', () => {
    expect(hasWords('Gasthaus Eiche', 'EICHE gast', 'de')).toBe(true);
    expect(hasWords('Gasthaus Eiche', 'eiche fluss', 'de')).toBe(false);
    for (const query of ['', '  ']) expect(hasWords('Gasthaus Eiche', query, 'de')).toBe(true);
  });
});
