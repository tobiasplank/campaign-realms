import { describe, expect, it } from 'vitest';
import { parsePublicEvent, type DmEvent, type EncounterEvent, type PublicEvent } from '../events';
import { actionEvents } from '../actions';
import { fightLog, logActions } from '../fightLog';
import { deriveState } from '../state';

const DM = 'dm-user';
const PLAYER = 'player-user';
const BRAM = '01a24f67-bae7-77a8-bb61-c224b3b185b8';
const authority = { dmIds: new Set([DM]), owners: new Map([[BRAM, PLAYER]]) };
let seq = 0;
const ev = (event: PublicEvent | DmEvent, authorId = DM): EncounterEvent => ({ seq: ++seq, authorId, scope: 'all', createdAt: '2026-12-16T10:00:00Z', event });
const fixed = () => 0.5;

const fight = (): EncounterEvent[] => {
  seq = 0;
  return [
    ev({ t: 'start', title: 'Ambush' }),
    ev({ t: 'join', combatants: [{ pid: 'bram', name: 'Bram', side: 'players', kind: 'pc', characterId: BRAM }, { pid: 'b1', name: 'Bandit', side: 'enemies', kind: 'monster' }, { pid: 'b2', name: 'Bandit 2', side: 'enemies', kind: 'monster' }] }),
    ev({ t: 'inits', rolls: [{ pid: 'bram', value: 15, dice: [13], mod: 2 }, { pid: 'b1', value: 10, dice: [9], mod: 1 }, { pid: 'b2', value: 5, dice: [4], mod: 1 }] }),
    ev({ t: 'turn', pid: 'bram', round: 1 }),
  ];
};
const send = (list: EncounterEvent[], events: { event: PublicEvent | DmEvent }[], authorId = DM) => {
  for (const item of events) list.push(ev(item.event, authorId));
};
const reader = { mine: (pid: string) => pid === 'bram' };

describe('the fight log (S3)', () => {
  it('parses the new attack marks strictly and keeps old attacks', () => {
    const attack = { t: 'attack', pid: 'bram', target: 'b1', name: 'Shortbow', mode: 'normal', dice: [12], mod: 4, damage: null };
    expect(parsePublicEvent(attack)).toEqual(attack);
    expect(parsePublicEvent({ ...attack, ranged: true, more: true })).toEqual({ ...attack, ranged: true, more: true });
    expect(parsePublicEvent({ ...attack, ranged: false })).toBeNull();
    expect(parsePublicEvent({ ...attack, more: 1 })).toBeNull();
  });

  it('shows an attack against two targets as one action with the ranged symbol', () => {
    const list = fight();
    send(list, actionEvents('bram', { name: 'Shortbow', toHit: 4, damage: '1d6+2', ranged: true }, ['b1', 'b2'], 'normal', undefined, fixed, undefined, true), PLAYER);
    const actions = logActions(deriveState(list, authority));
    expect(actions).toHaveLength(1);
    expect(actions[0]).toMatchObject({ pid: 'bram', name: 'Shortbow', symbol: 'ranged' });
    expect(actions[0].records.map((record) => record.target)).toEqual(['b1', 'b2']);
  });

  it('keeps two attacks of the same weapon apart when they are separate actions', () => {
    const list = fight();
    send(list, actionEvents('bram', { name: 'Shortsword', toHit: 4, damage: '1d6+2' }, ['b1'], 'normal', undefined, fixed, undefined, true), PLAYER);
    send(list, actionEvents('bram', { name: 'Shortsword', toHit: 4, damage: '1d6+2' }, ['b2'], 'normal', undefined, fixed, undefined, true), PLAYER);
    expect(logActions(deriveState(list, authority)).map((action) => [action.symbol, action.records.length])).toEqual([
      ['melee', 1],
      ['melee', 1],
    ]);
  });

  it('groups by turn, newest first, with the round and the turn combatant', () => {
    const list = fight();
    send(list, actionEvents('bram', { name: 'Fire Bolt', toHit: 5, damage: '1d10' }, ['b1'], 'normal', 1, fixed), PLAYER);
    list.push(ev({ t: 'act', pid: 'bram', action: 'disengage', cost: 'bonus' }, PLAYER));
    list.push(ev({ t: 'turn', pid: 'b1', round: 1 }));
    send(list, actionEvents('b1', { name: 'Scimitar', toHit: 3, damage: '1d6+1' }, ['bram'], 'normal', undefined, fixed));
    list.push(ev({ t: 'turn', pid: 'b2', round: 1 }));
    list.push(ev({ t: 'turn', pid: 'bram', round: 2 }));
    list.push(ev({ t: 'effect', pid: 'bram', targets: ['bram'], name: 'Second Wind', heal: { formula: '1d6+2', dice: [6], mod: 2 }, cost: 'bonus' }, PLAYER));
    const state = deriveState(list, authority);
    expect(state.turns.map((mark) => [mark.pid, mark.round])).toEqual([
      ['bram', 1],
      ['b1', 1],
      ['b2', 1],
      ['bram', 2],
    ]);
    const groups = fightLog(state, 'all', reader, 20);
    expect(groups.map((group) => [group.pid, group.round, group.actions.map((action) => action.symbol)])).toEqual([
      ['bram', 2, ['heal']],
      ['b1', 1, ['melee']],
      ['bram', 1, ['disengage', 'spell']],
    ]);
    // Only the newest actions, and filters
    expect(fightLog(state, 'all', reader, 1).flatMap((group) => group.actions.map((action) => action.name))).toEqual(['Second Wind']);
    expect(fightLog(state, 'hp', reader, 20).flatMap((group) => group.actions.map((action) => action.name))).toEqual(['Second Wind']);
    expect(fightLog(state, 'open', reader, 20).flatMap((group) => group.actions.map((action) => action.name))).toEqual(['Scimitar', 'Fire Bolt']);
    expect(fightLog(state, 'mine', { mine: (pid) => pid === 'b2' }, 20)).toEqual([]);
  });

  it('keeps what a DM role corrected', () => {
    const list = fight();
    list.push(ev({ t: 'effect', pid: 'b1', targets: ['bram'], name: 'Burning oil', damage: { formula: '2d4', dice: [4, 4], mod: 0 } }));
    let state = deriveState(list, authority);
    expect(state.attacks[0]).toMatchObject({ outcome: 'hit', applied: 8 });
    expect(state.attacks[0].original).toBeUndefined();
    list.push(ev({ t: 'resolve', attack: state.attacks[0].seq, target: 'bram', outcome: 'half', amount: 4, override: true }));
    state = deriveState(list, authority);
    expect(state.attacks[0]).toMatchObject({ outcome: 'half', applied: 4, original: { outcome: 'hit', applied: 8 } });
    // A first decision is no correction
    list.push(ev({ t: 'attack', pid: 'b1', target: 'bram', name: 'Scimitar', mode: 'normal', dice: [15], mod: 3, damage: { formula: '1d6+1', dice: [4], mod: 1 } }));
    state = deriveState(list, authority);
    list.push(ev({ t: 'resolve', attack: state.attacks[1].seq, target: 'bram', outcome: 'hit', amount: 5 }));
    expect(deriveState(list, authority).attacks[1].original).toBeUndefined();
  });
});
