import { describe, expect, it } from 'vitest';
import { buildWikiGraph, type WikiItem } from '../../wiki/graph';
import { newWikiPayload, type WikiType } from '../../wiki/entry';
import { matchesKind, parseWorldRef, searchWorld, typesOf, worldPath, worldRef, worldTree } from '..';
import { parseJournalEntry } from '../../journal/entry';

const id = (n: number) => `01900000-0000-7000-8000-${String(n).padStart(12, '0')}`;
function node(n: number, title: string, type: WikiType, links: { locatedIn?: number; partOf?: number } = {}): WikiItem {
  const payload = newWikiPayload(id(100 + n), title);
  payload.type = type;
  if (links.locatedIn) payload.links.locatedIn = id(links.locatedIn);
  if (links.partOf) payload.links.partOf = { id: id(links.partOf) };
  return { id: id(n), code: String(n).padStart(10, '0'), visibility: 'party', payload, updatedAt: '2026-12-12T00:00:00Z' };
}

const graph = buildWikiGraph(
  [
    node(1, 'Aldor', 'continent'),
    node(2, 'Westmark', 'kingdom', { locatedIn: 1 }),
    node(3, 'Thornwick', 'city', { locatedIn: 2 }),
    node(4, 'The Gilded Goose', 'building', { locatedIn: 3 }),
    node(5, 'City Watch', 'authority'),
    node(6, 'Night Patrol', 'military', { partOf: 5 }),
    node(7, 'Mara', 'person', { locatedIn: 4 }),
  ],
  'en',
);

describe('world references', () => {
  it('round-trips and rejects other values', () => {
    expect(parseWorldRef(worldRef(id(3)))).toBe(id(3));
    expect(parseWorldRef(id(3))).toBeNull();
    expect(parseWorldRef('world:nope')).toBeNull();
  });
});

describe('world kinds', () => {
  it('sorts types into places, groups and persons', () => {
    expect(matchesKind('city', 'place')).toBe(true);
    expect(matchesKind('military', 'group')).toBe(true);
    expect(matchesKind('person', 'place')).toBe(false);
    expect(typesOf('person')).toEqual(['person', 'creature']);
  });
});

describe('world graph', () => {
  it('builds the path from the top down', () => {
    expect(worldPath(graph, id(4)).map((item) => item.payload.title)).toEqual(['Aldor', 'Westmark', 'Thornwick', 'The Gilded Goose']);
    expect(worldPath(graph, id(6)).map((item) => item.payload.title)).toEqual(['City Watch', 'Night Patrol']);
    expect(worldPath(graph, id(99))).toEqual([]);
  });

  it('arranges places and groups as trees', () => {
    const places = worldTree(graph, 'place');
    expect(places.map((root) => root.item.payload.title)).toEqual(['Aldor']);
    expect(places[0].children[0].children[0].item.payload.title).toBe('Thornwick');
    expect(worldTree(graph, 'group').map((root) => root.item.payload.title)).toEqual(['City Watch']);
  });

  it('searches within a kind', () => {
    expect(searchWorld(graph, 'goose', 'place').map((item) => item.payload.title)).toEqual(['The Gilded Goose']);
    expect(searchWorld(graph, 'mara', 'place')).toEqual([]);
    expect(searchWorld(graph, 'mara', 'person')).toHaveLength(1);
  });
});

describe('journal places', () => {
  const base = { v: 1, type: 'entry', title: 'T', text: '', author: { kind: 'player' }, sessionId: null, inGameDate: '', assignedUserId: null, assignedCharacterId: null };
  it('keeps old entries without a place valid and reads the place', () => {
    expect(parseJournalEntry(base)?.placeId).toBeUndefined();
    expect(parseJournalEntry({ ...base, placeId: id(3) })?.placeId).toBe(id(3));
    expect(parseJournalEntry({ ...base, placeId: 'x' })).toBeNull();
  });
});
