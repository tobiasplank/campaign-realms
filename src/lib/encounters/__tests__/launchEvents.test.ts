import { describe, expect, it } from 'vitest';
import { en } from '../../../i18n/en';
import { buildWorldGraph } from '../../world';
import { parseDmEvent, parsePublicEvent } from '../eventParse';
import type { Launch } from '../launch';
import { joiningEvents, launchEvents } from '../launchEvents';
import type { EncounterPayload } from '../prepared';
import { DEFAULT_PURSUIT } from '../pursuit';
import { deriveState } from '../state';

const LAIR = '01a24f67-bae7-77a8-bb61-c224b3b185c1';
const built: Launch = {
  combatants: [
    { pid: 'bram', name: 'Bram', side: 'players', kind: 'pc', characterId: '01a24f67-bae7-77a8-bb61-c224b3b185b8' },
    { pid: 'w1', name: 'Wolf 1', side: 'enemies', kind: 'monster' },
  ],
  stats: [{ pid: 'w1', ac: 13, hpMax: 11, initMod: 2 }],
  initiatives: [{ pid: 'w1', value: 14, dice: [12], mod: 2 }],
  late: [],
  members: [{ key: 'wolf', pids: ['w1'] }],
  groups: [{ key: 'wolf', pids: ['w1'] }],
};
const payload: EncounterPayload = { v: 1, name: 'The lair', description: 'It is dark', dmNotes: 'A trap waits', location: `world:${LAIR}`, participants: [] };
const eventsOf = (visibility: 'party' | 'gm', change: Partial<EncounterPayload> = {}) =>
  launchEvents({
    payload: { ...payload, ...change },
    built,
    kinds: null,
    sideNames: en.encounters.sides,
    graph: buildWorldGraph([{ id: LAIR, visibility, updatedAt: '', payload: { v: 1, title: 'Wolf lair', type: 'cave', parentId: null, summary: '', wikiId: null } }], 'en'),
    difficulty: null,
    reward: { mode: 'manual', groups: [] },
  });
const publicText = (events: ReturnType<typeof eventsOf>) => JSON.stringify(events.filter((item) => item.scope === 'all'));

describe('the events a fight begins with', () => {
  it('come in their order and parse as readers parse them', () => {
    const events = eventsOf('party', { pursuit: { ...DEFAULT_PURSUIT, quarry: 'opponents', distance: 60 } });
    expect(events.map(({ scope, event }) => `${scope}:${event.t}`)).toEqual(['all:start', 'all:join', 'gm:stats', 'gm:notes', 'all:brief', 'gm:reward', 'all:inits', 'gm:ground', 'gm:planned']);
    for (const { scope, event } of events) expect((scope === 'all' ? parsePublicEvent : parseDmEvent)(event)).toEqual(event);
  });

  it('name the place to players only when they may see it', () => {
    expect(publicText(eventsOf('party'))).toContain('Wolf lair');
    expect(publicText(eventsOf('gm'))).not.toContain('Wolf lair');
  });

  it('keep notes, values and the names of hidden opponents from players', () => {
    const events = publicText(eventsOf('party', { hideOpponents: true }));
    expect(events).not.toMatch(/A trap waits|hpMax|Wolf 1/);
    expect(events).toContain('Bram');
  });
});

describe('the events of someone who joins later', () => {
  const wolf: Launch = { ...built, combatants: [{ pid: 'w2', name: 'Wolf', side: 'enemies', kind: 'monster' }], stats: [], initiatives: [] };

  it('number monsters of the same kind on', () => {
    const { combatants } = deriveState([{ seq: 1, authorId: 'dm', scope: 'all', createdAt: '2026-12-29T10:00:00Z', event: { t: 'join', combatants: built.combatants } }], { dmIds: new Set(['dm']), owners: new Map() });
    expect(joiningEvents(wolf, 'enemies', { combatants, factions: [], reserve: [] })).toEqual([{ scope: 'all', event: { t: 'join', combatants: [{ ...wolf.combatants[0], name: 'Wolf 2' }] } }]);
    expect(joiningEvents(wolf, 'enemies', { combatants: [], factions: [], reserve: [] })[0].event).toMatchObject({ combatants: [{ name: 'Wolf' }] });
  });
});
