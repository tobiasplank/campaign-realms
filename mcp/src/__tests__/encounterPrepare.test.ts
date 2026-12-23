import { describe, expect, it } from 'vitest';
import { opponentParticipant, parsePrepareArgs, personParticipants, preparedPayload, type PersonNames } from '../tools/encounter';
import { InputError } from '../input';
import type { WorldNode } from '../../../src/lib/world';

const PLACE = '01a240e4-26d7-79b3-b850-bfdd13a7bc1d';
const CREATURE = '01a240ba-49b1-7b35-aa51-8d1cce39a2ff';
const nodes: WorldNode[] = [{ id: PLACE, visibility: 'party', updatedAt: '2026-12-16T10:00:00Z', payload: { v: 1, title: 'Mill', type: 'building', parentId: null, summary: '', wikiId: null } }];
const monsters = [
  { slug: 'wolf', names: ['Wolf', 'Wolf'] },
  { slug: 'goblin-warrior', names: ['Goblin Warrior', 'Goblinkrieger'] },
];

describe('encounter_prepare (plan MCP server, encounters only prepared)', () => {
  it('reads the arguments with defaults and limits', () => {
    const args = parsePrepareArgs({ name: ' Ambush ', opponents: [{ monster: 'Wolf' }, { monster: 'goblin-warrior', count: 3, side: 'neutral', label: 'Scouts' }] });
    expect(args).toEqual({ name: 'Ambush', description: '', dmNotes: '', placeId: null, tags: [], opponents: [{ monster: 'Wolf', count: 1, side: 'enemies' }, { monster: 'goblin-warrior', count: 3, side: 'neutral', label: 'Scouts' }], participants: [], ai: 'generated' });
    expect(parsePrepareArgs({ name: 'x', ai: 'translated' }).ai).toBe('translated');
    expect(() => parsePrepareArgs({ name: 'x', ai: 'mostly' })).toThrow(InputError);
    expect(() => parsePrepareArgs({ name: 'x', opponents: [{ monster: 'Wolf', count: 0 }] })).toThrow(InputError);
    expect(() => parsePrepareArgs({ name: 'x', opponents: [{ monster: 'Wolf', count: 21 }] })).toThrow(InputError);
    expect(() => parsePrepareArgs({ name: 'x', opponents: [{ monster: 'Wolf', side: 'players' }] })).toThrow(InputError);
    expect(() => parsePrepareArgs({ name: 'x', opponents: [{ monster: 'Wolf', hp: 5 }] })).toThrow(InputError);
    expect(() => parsePrepareArgs({ name: '' })).toThrow(InputError);
  });

  it('finds SRD monsters by slug or name in any language, and campaign creatures by id', () => {
    const creatures = new Set([CREATURE]);
    expect(opponentParticipant({ monster: 'goblinkrieger', count: 2, side: 'enemies' }, monsters, creatures, 'k1')).toMatchObject({ source: 'srd', ref: 'goblin-warrior', count: 2 });
    expect(opponentParticipant({ monster: ' wolf ', count: 1, side: 'allies' }, monsters, creatures, 'k2')).toEqual({ key: 'k2', source: 'srd', ref: 'wolf', count: 1, side: 'allies' });
    expect(opponentParticipant({ monster: CREATURE, count: 1, side: 'enemies' }, monsters, creatures, 'k3')).toMatchObject({ source: 'creature', ref: CREATURE });
    expect(() => opponentParticipant({ monster: 'Beholder', count: 1, side: 'enemies' }, monsters, creatures, 'k4')).toThrow(InputError);
  });

  it('builds a marked payload the app reads, with the place as world reference', () => {
    const args = parsePrepareArgs({ name: 'Ambush', description: 'Howls in the fog.', dmNotes: 'They flee at half.', placeId: PLACE, tags: ['Chapter 1'] });
    const participants = [opponentParticipant({ monster: 'wolf', count: 3, side: 'enemies' }, monsters, new Set(), 'k1')];
    expect(preparedPayload(args, participants, nodes)).toEqual({ v: 1, name: 'Ambush', description: 'Howls in the fog.', dmNotes: 'They flee at half.', location: `world:${PLACE}`, tags: ['Chapter 1'], participants, ai: 'generated' });
    expect(() => preparedPayload({ ...args, placeId: CREATURE }, participants, nodes)).toThrow(InputError);
  });

  describe('characters, NPCs and parties (FB-19)', () => {
    const [ANNA, TWIN, TWIN_2, GUARD, GROUP] = ['1', '2', '3', '4', '5'].map((digit) => `01a240ba-49b1-7b35-aa51-8d1cce39a2f${digit}`) as [string, string, string, string, string];
    const names: PersonNames = {
      character: new Map([[ANNA, ['Anna']], [TWIN, ['Twin']], [TWIN_2, ['twin']]]),
      npc: new Map([[GUARD, ['Gate guard']]]),
      party: new Map([[GROUP, ['The Lanterns', 'Die Laternen']]]),
    };
    const keys = () => {
      let next = 0;
      return () => `p${++next}`;
    };
    const wanted = (participants: unknown) => parsePrepareArgs({ name: 'x', participants }).participants;

    it('reads kind, name and side, with the sides the app picks', () => {
      expect(wanted([{ kind: 'character', who: ' Anna ' }, { kind: 'party', who: 'x' }, { kind: 'npc', who: 'y' }, { kind: 'npc', who: 'z', side: 'allies', label: 'Old guard' }])).toEqual([
        { kind: 'character', who: 'Anna', side: 'players' },
        { kind: 'party', who: 'x', side: 'players' },
        { kind: 'npc', who: 'y', side: 'enemies' },
        { kind: 'npc', who: 'z', side: 'allies', label: 'Old guard' },
      ]);
      for (const bad of [{ kind: 'pc', who: 'Anna' }, { kind: 'npc' }, { kind: 'npc', who: 'y', count: 2 }, { kind: 'npc', who: 'y', side: 'foes' }, { kind: 'character', who: 'Anna', label: 'A' }, 'Anna']) expect(() => wanted([bad])).toThrow(InputError);
      expect(() => wanted('Anna')).toThrow(InputError);
    });

    it('finds them by id or by name in any language, and the app reads the result', () => {
      const persons = personParticipants(wanted([{ kind: 'character', who: 'anna' }, { kind: 'character', who: TWIN_2 }, { kind: 'npc', who: 'Gate Guard' }, { kind: 'party', who: 'die laternen' }]), names, keys());
      expect(persons).toEqual([
        { key: 'p1', source: 'pc', ref: ANNA, count: 1, side: 'players' },
        { key: 'p2', source: 'pc', ref: TWIN_2, count: 1, side: 'players' },
        { key: 'p3', source: 'npc', ref: GUARD, count: 1, side: 'enemies' },
        { key: 'p4', source: 'party', ref: GROUP, count: 1, side: 'players' },
      ]);
      expect(preparedPayload(parsePrepareArgs({ name: 'x' }), persons, []).participants).toEqual(persons);
    });

    it('refuses unknown names, names two of them share and entering one twice', () => {
      const find = (participants: unknown) => () => personParticipants(wanted(participants), names, keys());
      expect(find([{ kind: 'npc', who: 'Anna' }])).toThrow('There are: "Gate guard"');
      expect(find([{ kind: 'character', who: 'Twin' }])).toThrow(TWIN_2);
      expect(find([{ kind: 'character', who: 'Anna' }, { kind: 'character', who: ANNA }])).toThrow('entered twice');
    });
  });
});
