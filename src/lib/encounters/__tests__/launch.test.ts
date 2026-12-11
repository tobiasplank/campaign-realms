import { describe, expect, it } from 'vitest';
import { buildLaunch } from '../launch';
import { parsePublicEvent } from '../events';
import type { PreparedParticipant } from '../prepared';

const BRAM = '01a24f67-bae7-77a8-bb61-c224b3b185b8';
const TAMSIN = '01a266a2-1d43-7e0b-882d-63449d93e41d';
const PARTY = '01a2425b-785b-7000-8000-000000000001';

const ctx = {
  names: new Map([
    [`pc:${BRAM}`, 'Bram'],
    [`pc:${TAMSIN}`, 'Tamsin'],
    ['srd:bandit', 'Bandit'],
  ]),
  creatureStats: new Map(),
  partyMembers: new Map([[PARTY, [BRAM, TAMSIN]]]),
  characters: new Set([BRAM, TAMSIN]),
  surprised: new Set(['players'] as const),
  unknownName: 'Unknown',
  srdStats: async () => ({ ac: 12, hpMax: 11, initMod: 1 }),
};

describe('buildLaunch', () => {
  it('numbers monsters, expands parties once and rolls monster initiative', async () => {
    const participants: PreparedParticipant[] = [
      { key: 'a', source: 'srd', ref: 'bandit', count: 3, side: 'enemies' },
      { key: 'b', source: 'pc', ref: BRAM, count: 1, side: 'players' },
      { key: 'c', source: 'party', ref: PARTY, count: 1, side: 'players' },
    ];
    const launch = await buildLaunch(participants, ctx);
    expect(launch.combatants.map((item) => item.name)).toEqual(['Bandit 1', 'Bandit 2', 'Bandit 3', 'Bram', 'Tamsin']);
    expect(launch.combatants.filter((item) => item.kind === 'pc').every((item) => item.surprised)).toBe(true);
    expect(launch.combatants.filter((item) => item.kind === 'monster').some((item) => item.surprised)).toBe(false);
    expect(launch.stats).toHaveLength(3);
    expect(launch.stats[0]).toMatchObject({ ac: 12, hpMax: 11, initMod: 1 });
    expect(parsePublicEvent({ t: 'inits', rolls: launch.initiatives })).not.toBeNull();
    expect(launch.initiatives.every((roll) => roll.dice.length === 1)).toBe(true);
  });

  it('records the sheet modifier of player characters without rolling for them', async () => {
    const launch = await buildLaunch([{ key: 'p', source: 'party', ref: PARTY, count: 1, side: 'players' }], { ...ctx, characterInitMods: new Map([[TAMSIN, 3]]) });
    const tamsin = launch.combatants.find((item) => item.characterId === TAMSIN);
    expect(launch.stats).toEqual([{ pid: tamsin?.pid, ac: null, hpMax: null, initMod: 3 }]);
    expect(launch.initiatives).toHaveLength(0);
  });

  it('skips characters already in the encounter or outside the campaign', async () => {
    const launch = await buildLaunch([{ key: 'c', source: 'party', ref: PARTY, count: 1, side: 'players' }], { ...ctx, characters: new Set([TAMSIN]) }, new Set([TAMSIN]));
    expect(launch.combatants).toEqual([]);
  });
});
