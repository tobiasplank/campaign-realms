import { describe, expect, it } from 'vitest';
import { buildWorldGraph, type WorldNode } from '../../world';
import type { WorldType } from '../../world/node';
import { parseDmEvent, parsePublicEvent } from '../eventParse';
import { movedPursuit, placeSurroundings } from '../placeSurroundings';
import { DEFAULT_PURSUIT } from '../pursuit';

const node = (id: string, type: WorldType, parentId: string | null = null): WorldNode => ({ id, visibility: 'gm', updatedAt: '', payload: { v: 1, title: id, type, parentId, summary: '', wikiId: null } });
const graph = buildWorldGraph(
  [node('coast', 'region'), node('phandalin', 'village', 'coast'), node('city', 'city', 'coast'), node('inn', 'building', 'city'), node('hideout', 'cave', 'coast'), node('den', 'building', 'hideout'), node('sewer', 'cave', 'city'), node('lane', 'street', 'coast'), node('camp', 'outpost', 'coast')],
  'en',
);

describe('surroundings of a place', () => {
  it.each([
    ['hideout', 'caves'],
    ['city', 'town'],
    ['lane', 'town'],
    ['phandalin', 'village'],
    ['camp', 'outpost'],
    // The closest one says it, whatever lies around
    ['inn', 'indoors'],
    ['den', 'indoors'],
    ['sewer', 'caves'],
    // Nothing says it
    ['coast', null],
    ['gone', null],
    [null, null],
  ] as const)('of %s: %s', (id, expected) => {
    expect(placeSurroundings(graph, id)).toBe(expected);
  });

  it('follow the encounter to another place, but never replace a choice by hand', () => {
    const caves = movedPursuit(DEFAULT_PURSUIT, graph, null, 'hideout');
    expect(caves).toEqual({ ...DEFAULT_PURSUIT, surroundings: 'caves' });
    expect(movedPursuit(caves, graph, 'hideout', 'coast')).toEqual(DEFAULT_PURSUIT);
    const swamp = { ...DEFAULT_PURSUIT, surroundings: 'swamp' } as const;
    expect(movedPursuit(swamp, graph, null, 'hideout')).toBe(swamp);
    const { surroundings: _none, ...none } = DEFAULT_PURSUIT;
    expect(movedPursuit(none, graph, null, 'hideout')).toBe(none);
  });

  it('stay with the DM roles until a pursuit begins', () => {
    const ground = { t: 'ground', surroundings: 'caves' };
    expect(parseDmEvent(ground)).toEqual(ground);
    expect(parseDmEvent({ t: 'ground', surroundings: 'Cragmaw' })).toBeNull();
    expect(parseDmEvent({ ...ground, place: 'Cragmaw' })).toBeNull();
    // Not in anything players can read
    expect(parsePublicEvent(ground)).toBeNull();
    expect(parsePublicEvent({ t: 'brief', surroundings: 'caves' })).toBeNull();
  });
});
