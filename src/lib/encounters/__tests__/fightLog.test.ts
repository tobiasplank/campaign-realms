import { describe, expect, it } from 'vitest';
import { parseDmEvent, parsePublicEvent, type DmEvent, type EncounterEvent, type PublicEvent } from '../events';
import { actionEvents, trayRollEvent } from '../actions';
import { playerView } from '../conceal';
import { fightLog, logActions } from '../fightLog';
import { deriveState } from '../state';

const DM = 'dm-user';
const PLAYER = 'player-user';
const BRAM = '01a24f67-bae7-77a8-bb61-c224b3b185b8';
const authority = { dmIds: new Set([DM]), owners: new Map([[BRAM, PLAYER]]) };
let seq = 0;
const ev = (event: PublicEvent | DmEvent, authorId = DM, scope: 'all' | 'gm' = 'all'): EncounterEvent => ({ seq: ++seq, authorId, scope, createdAt: '2026-12-16T10:00:00Z', event });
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

  it('shows effects without a target, such as a stat block Parry, until they are taken back', () => {
    const list = fight();
    list.push(ev({ t: 'effect', pid: 'b1', targets: [], name: 'Parry', cost: 'reaction' }));
    const actions = logActions(deriveState(list, authority));
    expect(actions.map((action) => [action.pid, action.name, action.symbol, action.records.length])).toEqual([['b1', 'Parry', 'effect', 0]]);
    expect(deriveState(list, authority).combatants.find((item) => item.pid === 'b1')?.spent).toEqual(['reaction']);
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

describe('free rolls in the fight (S3)', () => {
  const roll = { formula: '2d6+1', dice: [3, 5], mod: 1 };

  it('parses roll events strictly in both scopes', () => {
    expect(parsePublicEvent({ t: 'roll', label: 'Free roll', roll, pid: 'bram' })).toEqual({ t: 'roll', label: 'Free roll', roll, pid: 'bram' });
    expect(parseDmEvent({ t: 'roll', label: 'Free roll', roll })).toEqual({ t: 'roll', label: 'Free roll', roll });
    expect(parsePublicEvent({ t: 'roll', label: 'Free roll', roll: { ...roll, dice: [3, 7] } })).toBeNull();
    expect(parsePublicEvent({ t: 'roll', label: 'Free roll', roll: { ...roll, mod: 2 } })).toBeNull();
    expect(parsePublicEvent({ t: 'roll', label: '', roll })).toBeNull();
    expect(parsePublicEvent({ t: 'roll', label: 'Free roll', roll, hidden: true })).toBeNull();
  });

  it('turns a dice tray entry into an event and refuses what readers would reject', () => {
    expect(trayRollEvent({ label: ' Free roll: 2d6+1 ', formula: '2d6+1', dice: [3, 5], modifier: 1 }, 'bram')).toEqual({ t: 'roll', label: 'Free roll: 2d6+1', roll, pid: 'bram' });
    expect(trayRollEvent({ label: 'Free roll', formula: '2d6+1 ×50%', dice: [3, 5], modifier: 1 })).toBeNull();
    expect(trayRollEvent({ label: 'Free roll', formula: '2d6', dice: [3], modifier: 0 })).toBeNull();
  });

  it('records public rolls of players for own characters only, and hidden rolls of DM roles only', () => {
    const list = fight();
    list.push(ev({ t: 'roll', label: 'Bram rolls', roll, pid: 'bram' }, PLAYER));
    list.push(ev({ t: 'roll', label: 'Bandit rolls', roll, pid: 'b1' }, PLAYER));
    list.push(ev({ t: 'roll', label: 'Anyone', roll }, PLAYER));
    list.push(ev({ t: 'roll', label: 'Secret', roll }, DM, 'gm'));
    list.push(ev({ t: 'roll', label: 'Forged secret', roll }, PLAYER, 'gm'));
    const state = deriveState(list, authority);
    expect(state.rolls.map((item) => [item.label, item.total, item.hidden, item.byDm])).toEqual([
      ['Bram rolls', 9, false, false],
      ['Anyone', 9, false, false],
      ['Secret', 9, true, true],
    ]);
    const all = fightLog(state, 'all', reader, 20).flatMap((group) => group.actions.map((action) => [action.kind, action.name]));
    expect(all).toEqual([
      ['roll', 'Secret'],
      ['roll', 'Anyone'],
      ['roll', 'Bram rolls'],
    ]);
    expect(fightLog(state, 'hidden', reader, 20).flatMap((group) => group.actions.map((action) => action.name))).toEqual(['Secret']);
    expect(fightLog(state, 'mine', reader, 20).flatMap((group) => group.actions.map((action) => action.name))).toEqual(['Bram rolls']);
  });

  it('keeps rolls of hidden opponents out of the players view', () => {
    seq = 0;
    const list = [
      ev({ t: 'start', title: 'Ambush' }),
      ev({ t: 'join', combatants: [{ pid: 'w1', name: 'Wolf', side: 'enemies', kind: 'monster', hidden: true }] }),
      ev({ t: 'roll', label: 'Wolf rolls', roll, pid: 'w1' }),
      ev({ t: 'roll', label: 'Table roll', roll }),
    ];
    expect(playerView(deriveState(list, authority)).rolls.map((item) => item.label)).toEqual(['Table roll']);
  });
});
