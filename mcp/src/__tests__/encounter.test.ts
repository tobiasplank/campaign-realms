import { describe, expect, it } from 'vitest';
import { encounterStateText, endedText, pausedText, type StateWords } from '../tools/encounter';
import { concealOpponents, playerView } from '../../../src/lib/encounters/conceal';
import type { DmEvent, EncounterEvent, JoinedCombatant, PublicEvent } from '../../../src/lib/encounters/events';
import { deriveState } from '../../../src/lib/encounters/state';
import { en } from '../../../src/i18n/en';

const DM = 'dm-user';
const PLAYER = 'player-user';
const BRAM = '01a24f67-bae7-77a8-bb61-c224b3b185b8';
const authority = { dmIds: new Set([DM]), owners: new Map([[BRAM, PLAYER]]) };
let seq = 0;
const ev = (event: PublicEvent | DmEvent, authorId = DM, scope: 'all' | 'gm' = 'all'): EncounterEvent => ({ seq: ++seq, authorId, scope, createdAt: '2026-12-16T10:00:00Z', event });

const launch: JoinedCombatant[] = [
  { pid: 'bram', name: 'Bram', side: 'players', kind: 'pc', characterId: BRAM },
  { pid: 'w1', name: 'Wolf 1', side: 'enemies', kind: 'monster' },
  { pid: 'w2', name: 'Wolf 2', side: 'enemies', kind: 'monster' },
];
const words: StateWords = { health: en.encounters.run.health, conditions: en.contentWizard.vocabulary.conditions };

function fight(): EncounterEvent[] {
  const hidden = concealOpponents(launch.slice(0, 2), [{ pid: 'w1', ac: 13, hpMax: 11, initMod: 2 }]);
  return [
    ev({ t: 'start', title: 'Woods' }),
    ev({ t: 'join', combatants: [...hidden.combatants, launch[2]] }),
    ev({ t: 'stats', entries: [...hidden.stats, { pid: 'w2', ac: 13, hpMax: 11, initMod: 2 }] }, DM, 'gm'),
    ev({ t: 'inits', rolls: [{ pid: 'w1', value: 15, dice: [13], mod: 2 }, { pid: 'w2', value: 9, dice: [7], mod: 2 }] }),
    ev({ t: 'init', pid: 'bram', value: 12, dice: [10], mod: 2 }, PLAYER),
    ev({ t: 'pcstate', pid: 'bram', hp: 9, hpMax: 14, temp: 0, dying: false, dead: false, conditions: [], deathSaves: { successes: 0, failures: 0 } }, PLAYER),
    ev({ t: 'cond', pid: 'bram', condition: 'prone', on: true }),
    ev({ t: 'turn', pid: 'bram', round: 1 }),
  ];
}

describe('encounter_state (plan MCP server, M5 first part)', () => {
  it('shows DM roles the order, the turn, hit points, Armor Class and hidden opponents', () => {
    const text = encounterStateText(deriveState(fight(), authority), ['Bram rolls 12.'], true, words);
    expect(text).toContain('Fight "Woods", round 1, turn of Bram.');
    const order = text.split('Turn order')[1];
    expect(order.indexOf('Wolf 1')).toBeLessThan(order.indexOf('Bram'));
    expect(order.indexOf('Bram')).toBeLessThan(order.indexOf('Wolf 2'));
    expect(text).toContain('> Bram | pc, players | initiative 12 | HP 9/14 | conditions: Prone');
    expect(text).toContain('Wolf 1 | monster, enemies | initiative 15 | HP 11/11 | AC 13 | hidden from players until its first turn');
    expect(text).toContain('- Bram rolls 12.');
  });

  it('leaves hidden opponents, monster hit points and Armor Class out for players', () => {
    const publicEvents = fight().filter((entry) => entry.scope === 'all');
    const state = playerView(deriveState(publicEvents, authority));
    const text = encounterStateText(state, [], false, words);
    expect(text).not.toContain('Wolf 1');
    expect(text).not.toContain('AC');
    expect(text).toContain('> Bram | pc, players | initiative 12 | HP 9/14 | conditions: Prone');
    expect(text).toContain('Wolf 2 | monster, enemies | initiative 9 | Unhurt');
    expect(text).toContain('Latest events:\n- none');
  });

  it('says which fights are paused', () => {
    expect(pausedText([{ state: deriveState(fight(), authority), pausedAt: '2026-12-16T11:00:00Z' }])).toBe('No fight is running. Paused by a Dungeon Master:\n- "Woods", round 1, paused since 2026-12-16T11:00:00Z');
  });

  it('names the fight that ended last', () => {
    const state = deriveState([...fight(), ev({ t: 'end', result: 'victory', xp: 100 })], authority);
    expect(endedText(state, '2026-12-16T11:00:00Z')).toBe('No fight is running. The last one, "Woods", ended at 2026-12-16T11:00:00Z, result: victory, 100 XP each.');
  });
});
