import { describe, expect, it } from 'vitest';
import { buildWorldGraph, descendantIds, matchesKind, namesNode, planWikiImport, parseWorldRef, searchWorld, typesOf, worldPath, worldRef, worldTree, type WorldNode } from '..';
import { parseWorldNode, type WorldType } from '../node';
import { parseJournalEntry } from '../../journal/entry';

const id = (n: number) => `01900000-0000-7000-8000-${String(n).padStart(12, '0')}`;
function node(n: number, title: string, type: WorldType, parent?: number, summary = ''): WorldNode {
  return { id: id(n), visibility: 'party', updatedAt: '2026-12-12T00:00:00Z', payload: { v: 1, title, type, parentId: parent ? id(parent) : null, summary, wikiId: n === 3 ? id(103) : null } };
}

const graph = buildWorldGraph(
  [
    node(1, 'Aldor', 'continent'),
    node(2, 'Westmark', 'kingdom', 1),
    node(3, 'Thornwick', 'city', 2),
    node(4, 'The Gilded Goose', 'building', 3, 'An inn by the river'),
    node(5, 'City Watch', 'authority'),
    node(6, 'Night Patrol', 'military', 5),
    node(7, 'Mara', 'person', 4),
    node(8, 'Loop A', 'region', 9),
    node(9, 'Loop B', 'region', 8),
  ],
  'en',
);

describe('world nodes', () => {
  const valid = { v: 1, title: ' Thornwick ', type: 'city', parentId: null, summary: '', wikiId: null };
  it('accepts valid nodes and trims', () => {
    expect(parseWorldNode(valid)?.title).toBe('Thornwick');
    expect(parseWorldNode({ ...valid, parentId: id(1), wikiId: id(2) })?.wikiId).toBe(id(2));
    // A street lies in a city or village
    expect(parseWorldNode({ ...valid, type: 'street', parentId: id(1) })?.type).toBe('street');
  });
  it('keeps the assistant mark and still reads nodes without it', () => {
    expect(parseWorldNode({ ...valid, ai: true })?.ai).toBe('generated');
    expect(parseWorldNode(valid)).not.toHaveProperty('ai');
    expect(parseWorldNode({ ...valid, ai: false })).toBeNull();
  });
  it('rejects unknown types, keys and bad ids', () => {
    expect(parseWorldNode({ ...valid, type: 'item' })).toBeNull();
    expect(parseWorldNode({ ...valid, extra: 1 })).toBeNull();
    expect(parseWorldNode({ ...valid, parentId: 'x' })).toBeNull();
    expect(parseWorldNode({ ...valid, title: '  ' })).toBeNull();
  });
});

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
  it('names a node only to those who can open it, and nothing while it loads', () => {
    expect(namesNode(graph, id(4), false)).toBe(true);
    expect(namesNode(graph, id(99), false)).toBe(false);
    // DM roles see that a place is gone
    expect(namesNode(graph, id(99), true)).toBe(true);
    expect(namesNode(null, id(4), true)).toBe(false);
    expect(namesNode(graph, null, true)).toBe(false);
  });

  it('builds the path from the top down', () => {
    expect(worldPath(graph, id(4)).map((item) => item.payload.title)).toEqual(['Aldor', 'Westmark', 'Thornwick', 'The Gilded Goose']);
    expect(worldPath(graph, id(6)).map((item) => item.payload.title)).toEqual(['City Watch', 'Night Patrol']);
    expect(worldPath(graph, id(99))).toEqual([]);
  });

  it('arranges places and groups as trees', () => {
    const places = worldTree(graph, 'place');
    expect(places.map((root) => root.node.payload.title)).toEqual(['Aldor', 'Loop A']);
    expect(places[0].children[0].children[0].node.payload.title).toBe('Thornwick');
    expect(worldTree(graph, 'group').map((root) => root.node.payload.title)).toEqual(['City Watch']);
  });

  it('searches within a kind', () => {
    expect(searchWorld(graph, 'goose', 'place').map((item) => item.payload.title)).toEqual(['The Gilded Goose']);
    expect(searchWorld(graph, 'mara', 'place')).toEqual([]);
    expect(searchWorld(graph, 'mara', 'person')).toHaveLength(1);
    expect(searchWorld(graph, 'river inn', 'place').map((item) => item.payload.title)).toEqual(['The Gilded Goose']);
  });

  it('survives parent loops and finds descendants', () => {
    expect(worldPath(graph, id(8)).map((item) => item.payload.title)).toEqual(['Loop B', 'Loop A']);
    const titles = worldTree(graph, 'place').map((root) => root.node.payload.title);
    expect(titles).toContain('Loop A');
    expect(titles).not.toContain('Loop B');
    expect([...descendantIds(graph, id(2))].sort()).toEqual([id(3), id(4), id(7)]);
    expect(graph.byWikiId.get(id(103))?.id).toBe(id(3));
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

describe('codex import', () => {
  const wiki = (n: number, title: string, type: string, links: { locatedIn?: number; partOf?: number } = {}, visibility: 'party' | 'gm' | 'selected' = 'party') => ({
    id: id(n),
    visibility,
    payload: { title, type, summary: `${title} text`, links: { locatedIn: links.locatedIn ? id(links.locatedIn) : undefined, partOf: links.partOf ? { id: id(links.partOf) } : undefined } },
  });
  let counter = 500;
  const plan = buildWorldGraph([node(3, 'Thornwick', 'city')], 'en');
  const result = planWikiImport(
    'c',
    [wiki(103, 'Thornwick', 'city'), wiki(201, 'Old Mill', 'building', { locatedIn: 103 }), wiki(202, 'Guild', 'organization'), wiki(203, 'Guild Hall Crew', 'military', { partOf: 202 }, 'selected'), wiki(204, 'A sword', 'item'), wiki(205, 'Mara', 'person', { locatedIn: 201 })],
    plan,
    () => id(counter++),
  );

  it('skips linked articles and other types', () => {
    expect(result.map((input) => input.title)).toEqual(['Old Mill', 'Guild', 'Guild Hall Crew', 'Mara']);
  });

  it('maps parents to existing and new nodes', () => {
    const byTitle = new Map(result.map((input) => [input.title, input]));
    expect(byTitle.get('Old Mill')?.parentId).toBe(id(3));
    expect(byTitle.get('Guild Hall Crew')?.parentId).toBe(byTitle.get('Guild')?.id);
    expect(byTitle.get('Mara')?.parentId).toBe(byTitle.get('Old Mill')?.id);
    expect(byTitle.get('Guild Hall Crew')?.visibility).toBe('gm');
    expect(byTitle.get('Old Mill')?.wikiId).toBe(id(201));
  });
});
