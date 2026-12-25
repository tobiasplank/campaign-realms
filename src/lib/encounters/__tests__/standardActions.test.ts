import { describe, expect, it } from 'vitest';
import { parsePublicEvent, type DmEvent, type EncounterEvent, type PublicEvent } from '../events';
import { describeEncounter } from '../describe';
import { parseEncounterReport } from '../report';
import { buildReport, reportState } from '../reportState';
import { deriveState } from '../state';
import { playerView } from '../conceal';
import { en } from '../../../i18n/en';

const DM = 'dm-user';
const PLAYER = 'player-user';
const OTHER = 'other-user';
const BRAM = '01a24f67-bae7-77a8-bb61-c224b3b185b8';
const authority = { dmIds: new Set([DM]), owners: new Map([[BRAM, PLAYER]]) };
let seq = 0;
const ev = (event: PublicEvent | DmEvent, authorId = DM, scope: 'all' | 'gm' = 'all'): EncounterEvent => ({ seq: ++seq, authorId, scope, createdAt: '2026-12-16T10:00:00Z', event });

const fight = (): EncounterEvent[] => {
  seq = 0;
  return [
    ev({ t: 'start', title: 'Ambush' }),
    ev({ t: 'join', combatants: [{ pid: 'bram', name: 'Bram', side: 'players', kind: 'pc', characterId: BRAM }, { pid: 'b1', name: 'Bandit', side: 'enemies', kind: 'monster' }, { pid: 'w1', name: 'Wolf', side: 'enemies', kind: 'monster', hidden: true }] }),
    ev({ t: 'inits', rolls: [{ pid: 'bram', value: 15, dice: [13], mod: 2 }, { pid: 'b1', value: 10, dice: [9], mod: 1 }, { pid: 'w1', value: 5, dice: [4], mod: 1 }] }),
    ev({ t: 'turn', pid: 'bram', round: 1 }),
  ];
};

describe('act events (S2)', () => {
  it('parses standard actions strictly', () => {
    expect(parsePublicEvent({ t: 'act', pid: 'bram', action: 'dodge' })).toEqual({ t: 'act', pid: 'bram', action: 'dodge' });
    expect(parsePublicEvent({ t: 'act', pid: 'bram', action: 'help', target: 'b1' })).toEqual({ t: 'act', pid: 'bram', action: 'help', target: 'b1' });
    expect(parsePublicEvent({ t: 'act', pid: 'bram', action: 'hide', cost: 'bonus' })).toEqual({ t: 'act', pid: 'bram', action: 'hide', cost: 'bonus' });
    // Attack and Magic are their own events; only Help names a target; unknown keys and costs fail
    expect(parsePublicEvent({ t: 'act', pid: 'bram', action: 'dash', cost: 'bonus', paid: { kind: 'use', key: 'x', count: 1 } })).toEqual({ t: 'act', pid: 'bram', action: 'dash', cost: 'bonus', paid: { kind: 'use', key: 'x', count: 1 } });
    expect(parsePublicEvent({ t: 'act', pid: 'bram', action: 'dash', paid: { kind: 'use', key: 'x', count: 0 } })).toBeNull();
    expect(parsePublicEvent({ t: 'act', pid: 'bram', action: 'attack' })).toBeNull();
    expect(parsePublicEvent({ t: 'act', pid: 'bram', action: 'magic' })).toBeNull();
    expect(parsePublicEvent({ t: 'act', pid: 'bram', action: 'dash', target: 'b1' })).toBeNull();
    expect(parsePublicEvent({ t: 'act', pid: 'bram', action: 'dash', cost: 'reaction' })).toBeNull();
    expect(parsePublicEvent({ t: 'act', pid: 'bram', action: 'dash', extra: 1 })).toBeNull();
  });

  it('records the action, spends it and keeps Dodge until the next own turn', () => {
    const list = fight();
    list.push(ev({ t: 'act', pid: 'bram', action: 'dodge' }, PLAYER));
    list.push(ev({ t: 'act', pid: 'bram', action: 'hide', cost: 'bonus' }, PLAYER));
    let state = deriveState(list, authority);
    const bram = () => state.combatants.find((item) => item.pid === 'bram')!;
    expect(state.acts.map((record) => [record.action, record.cost])).toEqual([
      ['dodge', 'action'],
      ['hide', 'bonus'],
    ]);
    expect(bram().spent).toEqual(['action', 'bonus']);
    expect(bram().dodging).toBe(true);
    list.push(ev({ t: 'turn', pid: 'b1', round: 1 }));
    state = deriveState(list, authority);
    expect(bram().dodging).toBe(true);
    list.push(ev({ t: 'turn', pid: 'bram', round: 2 }));
    state = deriveState(list, authority);
    expect(bram().dodging).toBe(false);
  });

  it('ignores acts a player sends for a character of someone else', () => {
    const list = fight();
    list.push(ev({ t: 'act', pid: 'bram', action: 'dodge' }, OTHER));
    list.push(ev({ t: 'act', pid: 'b1', action: 'dash' }, PLAYER));
    const state = deriveState(list, authority);
    expect(state.acts).toEqual([]);
  });

  it('keeps acts of hidden opponents from players, names acts in the cockpit and carries them in the report', () => {
    const list = fight();
    list.push(ev({ t: 'act', pid: 'w1', action: 'hide' }));
    list.push(ev({ t: 'act', pid: 'bram', action: 'help', target: 'b1' }, PLAYER));
    const state = deriveState(list, authority);
    expect(playerView(state).acts.map((record) => record.pid)).toEqual(['bram']);
    const lines = describeEncounter(list, authority, { ...en.cockpitChat.encounter, ...en.fightLines }, {}, {}, {}, {}, en.characters.sheet.actions).map((line) => line.text);
    expect(lines).toContain('Bram takes the Help action for Bandit.');
    const report = buildReport(playerView(state));
    const parsed = parseEncounterReport(JSON.parse(JSON.stringify(report)));
    expect(parsed?.acts).toEqual([{ seq: 6, pid: 'bram', action: 'help', target: 'b1', cost: 'action' }]);
    expect(reportState(parsed!).acts).toHaveLength(1);
    // Reports written before S2 have no acts and still parse
    const { acts: _acts, ...older } = report;
    expect(reportState(parseEncounterReport(older)!).acts).toEqual([]);
    expect(parseEncounterReport({ ...report, acts: [{ seq: 6, pid: 'bram', action: 'attack', cost: 'action' }] })).toBeNull();
  });
});
