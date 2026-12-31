import { describe, expect, it } from 'vitest';
import { buildWorldGraph, worldIcon, type WorldNode } from '../index';
import { bundleId, foldersAtStart, foldersTo, sortedFolders } from '../folders';
import type { WorldType } from '../node';
import { NO_TIES } from '../ties';
import { buildWorldView, onlyKind } from '../views';

const node = (id: string, type: WorldType, parentId: string | null = null, member: string[] = []): WorldNode => ({
  id,
  visibility: 'party',
  payload: { v: 1, title: id, type, summary: '', parentId, wikiId: null },
  updatedAt: '2026-12-26T00:00:00Z',
  ties: { ...NO_TIES, places: parentId ? [parentId] : [], partOf: type === 'authority' ? 'band' : null, member: member.map((id) => ({ id })) },
});

const graph = buildWorldGraph([node('land', 'continent'), node('town', 'city', 'land'), node('smith', 'person', 'town'), node('guard', 'person', 'town'), node('inn', 'building', 'town'), node('stranger', 'person'), node('band', 'tribe'), node('elders', 'authority'), node('scout', 'person', null, ['elders'])], 'en');
const places = buildWorldView(graph, [], 'geographic', 'en');
const groups = buildWorldView(graph, [], 'organizational', 'en');
const titles = (entries: readonly { node: WorldNode }[]) => entries.map((entry) => entry.node.id);

describe('the world register as folders', () => {
  it('keeps the persons of an entry apart', () => {
    const inside = sortedFolders(places.tree[0].children[0].children);
    expect([titles(inside.persons), titles(inside.rest)]).toEqual([['guard', 'smith'], ['inn']]);
  });

  it('opens every folder on the way to an entry and not the entry itself', () => {
    expect(foldersTo(places, 'smith')).toEqual(['land', 'town', bundleId('town')]);
    expect(foldersTo(places, 'inn')).toEqual(['land', 'town']);
    expect(foldersTo(groups, 'scout')).toEqual(['band', 'elders', bundleId('elders')]);
    for (const id of ['land', 'stranger', 'gone', 'band']) expect(foldersTo(places, id)).toEqual([]);
  });

  it('starts with the first level open, and with a filter with everything it left', () => {
    expect([...foldersAtStart(places.tree, 'any')]).toEqual(['land']);
    const persons = foldersAtStart(onlyKind(places.tree, 'person'), 'person');
    for (const id of ['smith', 'guard']) for (const folder of foldersTo(places, id)) expect(persons).toContain(folder);
  });

  it('knows a symbol for every kind of entry', () => {
    expect([worldIcon('city'), worldIcon('street'), worldIcon('organization'), worldIcon('creature')]).toEqual(['castle', 'map-pin', 'flag', 'user']);
  });
});
