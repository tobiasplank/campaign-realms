import { describe, expect, it } from 'vitest';
import { buildWorldGraph, worldIcon, worldTree, type WorldNode } from '../index';
import { bundleId, foldersAtStart, foldersTo, LOOSE, sortedEntries, sortedFolders, topFolders } from '../folders';
import type { WorldType } from '../node';

const node = (id: string, type: WorldType, parentId: string | null = null, wikiId: string | null = null): WorldNode => ({
  id,
  visibility: 'party',
  payload: { v: 1, title: id, type, summary: '', parentId, wikiId },
  updatedAt: '2026-12-26T00:00:00Z',
});

const graph = buildWorldGraph(
  [node('land', 'continent'), node('town', 'city', 'land'), node('guild', 'organization', 'town'), node('smith', 'person', 'guild'), node('guard', 'person', 'town', 'article'), node('inn', 'building', 'town'), node('abbot', 'person', 'town'), node('stranger', 'person'), node('band', 'tribe'), node('scout', 'person', 'band')],
  'en',
);
const titles = (entries: readonly { node: WorldNode }[]) => entries.map((entry) => entry.node.id);

describe('the world register as folders', () => {
  it('keeps places at the top and puts everything without a place into one folder', () => {
    const { places, loose } = topFolders(worldTree(graph));
    expect(titles(places)).toEqual(['land']);
    expect(titles(loose)).toEqual(['band', 'stranger']);
  });

  it('sorts what lies in an entry by kind', () => {
    const town = worldTree(graph)[1].children[0];
    expect(town.node.id).toBe('town');
    const inside = sortedFolders(town.children);
    expect([titles(inside.group), titles(inside.person), titles(inside.place)]).toEqual([['guild'], ['abbot', 'guard'], ['inn']]);
  });

  it('shows entries with an article first, otherwise by name', () => {
    expect(sortedEntries(graph.children.get('town') ?? []).person.map((entry) => entry.id)).toEqual(['guard', 'abbot']);
  });

  it('opens every folder on the way to an entry and not the entry itself', () => {
    expect(foldersTo(graph, 'smith')).toEqual(['land', 'town', bundleId('town', 'group'), 'guild', bundleId('guild', 'person')]);
    expect(foldersTo(graph, 'inn')).toEqual(['land', 'town']);
    expect(foldersTo(graph, 'land')).toEqual([]);
    expect(foldersTo(graph, 'scout')).toEqual([LOOSE, 'band', bundleId('band', 'person')]);
    expect(foldersTo(graph, 'gone')).toEqual([]);
  });

  it('starts with the first level open, and with a filter with everything it left', () => {
    expect([...foldersAtStart(worldTree(graph), 'any')]).toEqual(['land']);
    const persons = foldersAtStart(worldTree(graph, 'person'), 'person');
    for (const entry of graph.nodes) for (const id of foldersTo(graph, entry.id)) expect(persons).toContain(id);
    const strangers = buildWorldGraph([node('stranger', 'person')], 'en');
    expect([...foldersAtStart(worldTree(strangers), 'any')]).toEqual([LOOSE]);
  });

  it('knows a symbol for every kind of entry', () => {
    expect([worldIcon('city'), worldIcon('street'), worldIcon('organization'), worldIcon('creature')]).toEqual(['castle', 'map-pin', 'users', 'user']);
  });
});
