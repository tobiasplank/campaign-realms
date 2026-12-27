/**
 * A player character a DM role took out of the fight: what was done to it
 * before reaches its sheet, also when it is corrected later, and nothing
 * that ends with a fight stays there.
 */
import { describe, expect, it } from 'vitest';
import type { DmEvent, EncounterEvent, PublicEvent } from '../events';
import { bookEncounterChanges } from '../pcSync';
import { DEFAULT_PURSUIT_RULES, roundRules } from '../pursuitRules';
import { fightResult } from '../result';
import { deriveState } from '../state';
import { catchUp } from '../../play/rebase';
import { emptyPlayState, normalizePlayState, type CharacterPlayState, type PlayLimits } from '../../play/state';

const [DM, PLAYER] = ['dm-user', 'player-user'];
const MIRA = '01a24f67-bae7-77a8-bb61-c224b3b185b8';
const FIGHT = '01a2425b-785b-7000-8000-0000000000e1';
const authority = { dmIds: new Set([DM]), owners: new Map([[MIRA, PLAYER]]) };
const limits: PlayLimits = { maxHp: 20, conModifier: 0, slots: Array(9).fill(0), pact: null, hitDice: [], uses: [], freeCasts: [] };

/** Numbers the events by their place */
class Fight {
  readonly events: EncounterEvent[] = [];
  add(event: PublicEvent | DmEvent, authorId = DM): number {
    this.events.push({ seq: this.events.length + 1, authorId, scope: 'all', createdAt: '2026-12-27T18:00:00Z', event });
    return this.events.length;
  }
  book(from: CharacterPlayState): CharacterPlayState {
    return bookEncounterChanges(from, limits, FIGHT, this.events, authority, MIRA).state;
  }
}
const begun = () => {
  const fight = new Fight();
  fight.add({ t: 'join', combatants: [{ pid: 'mira', name: 'Mira', side: 'players', kind: 'pc', characterId: MIRA }, { pid: 'guard', name: 'Guard', side: 'enemies', kind: 'monster' }] });
  fight.add({ t: 'inits', rolls: [{ pid: 'mira', value: 18, dice: [18], mod: 0 }, { pid: 'guard', value: 10, dice: [10], mod: 0 }] });
  fight.add({ t: 'turn', pid: 'guard', round: 1 });
  return fight;
};
const attack = (fight: Fight) => fight.add({ t: 'attack', pid: 'guard', target: 'mira', name: 'Spear', mode: 'normal', dice: [15], mod: 3, damage: { formula: '1d6+2', dice: [3], mod: 2 } });
const hit = (fight: Fight) => {
  const seq = attack(fight);
  fight.add({ t: 'resolve', attack: seq, outcome: 'hit', amount: 5 });
  return seq;
};
const hold = (fight: Fight) => {
  const act = fight.add({ t: 'grab', pid: 'guard', target: 'mira', dc: 12, way: 'hold' });
  fight.add({ t: 'save', act, pid: 'mira', mode: 'normal', dice: [2], mod: 0, ability: 'dex' }, PLAYER);
};
const leave = (fight: Fight, owed = true) => fight.add({ t: 'leave', pid: 'mira', ...(owed ? { owed: true as const } : {}) });
const report = (fight: Fight, applied: number, author = PLAYER) => fight.add({ t: 'pcstate', pid: 'mira', applied, hp: 15, hpMax: 20, temp: 0, dying: false, dead: false, conditions: [], deathSaves: { successes: 0, failures: 0 } }, author);

describe('an attack corrected after the character left', () => {
  it.each([true, false])('no longer hurts when it missed after all (booked before: %s)', (booked) => {
    const fight = begun();
    const seq = hit(fight);
    leave(fight);
    const before = booked ? fight.book(emptyPlayState()) : emptyPlayState();
    expect(before.damage).toBe(booked ? 5 : 0);
    fight.add({ t: 'resolve', attack: seq, outcome: 'miss', amount: 0, override: true });
    expect(fight.book(before).damage).toBe(0);
  });

  it('hurts as much as the log says, also when it is resolved only then', () => {
    const fight = begun();
    const [first, second] = [attack(fight), hit(fight)];
    leave(fight);
    fight.add({ t: 'resolve', attack: second, outcome: 'half', amount: 2, override: true });
    fight.add({ t: 'resolve', attack: first, outcome: 'hit', amount: 5 });
    expect(fight.book(emptyPlayState()).damage).toBe(7);
    expect(deriveState(fight.events, authority).attacks.map((item) => item.applied)).toEqual([5, 2]);
  });

  it('changes nothing in fights from before: nothing of them was booked', () => {
    const fight = begun();
    const seq = hit(fight);
    leave(fight, false);
    fight.add({ t: 'resolve', attack: seq, outcome: 'hit', amount: 9, override: true });
    expect(fight.book(emptyPlayState())).toEqual(emptyPlayState());
  });

  it('counts no change by hand that a DM role takes back', () => {
    const fight = begun();
    const seq = fight.add({ t: 'pchp', pid: 'mira', change: 'damage', amount: 3 });
    leave(fight);
    const before = fight.book(emptyPlayState());
    expect(before.damage).toBe(3);
    fight.add({ t: 'pcundo', event: seq });
    expect(fight.book(before).damage).toBe(0);
  });

  it('is taken back whole by its author, with the condition it gave', () => {
    const fight = begun();
    fight.add({ t: 'join', combatants: [{ pid: 'ally', name: 'Ally', side: 'players', kind: 'pc', characterId: 'ally' }] });
    const both = { dmIds: authority.dmIds, owners: new Map([...authority.owners, ['ally', 'other-player']]) };
    fight.add({ t: 'turn', pid: 'ally', round: 1 });
    const act = fight.add({ t: 'saveact', pid: 'ally', targets: ['mira'], name: 'Web', ability: 'dex', dc: 12, half: false, condition: 'restrained', damage: { formula: '1d6', dice: [4], mod: 0 } }, 'other-player');
    fight.add({ t: 'save', act, pid: 'mira', mode: 'normal', dice: [2], mod: 0 }, PLAYER);
    fight.add({ t: 'resolve', attack: act, target: 'mira', outcome: 'hit', amount: 4 });
    fight.add({ t: 'cond', pid: 'mira', condition: 'restrained', on: true });
    leave(fight);
    const book = (from: CharacterPlayState) => bookEncounterChanges(from, limits, FIGHT, fight.events, both, MIRA).state;
    const hurt = book(emptyPlayState());
    expect(hurt).toMatchObject({ damage: 4, conditions: ['restrained'] });
    fight.add({ t: 'withdraw', event: act }, 'other-player');
    expect(book(hurt)).toMatchObject({ damage: 0 });
    expect(book(hurt).conditions ?? []).toEqual([]);
  });
});

describe('what ends with the fight', () => {
  it('lets go of a character that is taken out, whether its sheet knew of the hold or not', () => {
    for (const booked of [true, false]) {
      const fight = begun();
      hold(fight);
      const before = booked ? fight.book(emptyPlayState()) : emptyPlayState();
      expect(before.conditions ?? []).toEqual(booked ? ['grappled'] : []);
      leave(fight);
      expect(fight.book(before).conditions ?? []).toEqual([]);
      expect(deriveState(fight.events, authority).holds).toEqual([]);
    }
  });

  it('leaves conditions that outlast it, as the end of the fight does', () => {
    const fight = begun();
    hold(fight);
    for (const condition of ['prone', 'poisoned'] as const) fight.add({ t: 'cond', pid: 'mira', condition, on: true });
    leave(fight);
    expect(fight.book(emptyPlayState()).conditions).toEqual(['poisoned', 'prone']);
  });

  it('counts a pursuit the character was taken out of: its strain, its hits and no hold', () => {
    const fight = begun();
    const runner = (pid: string, at: number, breath: number) => ({ pid, at, speed: 30, breath });
    fight.add({ t: 'pursuit', id: 'h1', quarry: ['mira'], pursuers: ['guard'], runners: [runner('mira', 5, 0), runner('guard', 0, 3)], rules: roundRules({ ...DEFAULT_PURSUIT_RULES }) });
    fight.add({ t: 'turn', pid: 'mira', round: 2 });
    fight.add({ t: 'run', round: 2, runs: [{ pid: 'mira', feet: 0, sprint: 'action', con: { mode: 'normal', dice: [1], mod: 0 } }] });
    fight.add({ t: 'turn', pid: 'guard', round: 2 });
    const seq = hit(fight);
    hold(fight);
    const running = deriveState(fight.events, authority);
    expect(running.holds).toHaveLength(1);
    const strained = running.pcEffects.filter((effect) => effect.change === 'exhaustion').length;
    expect(strained).toBe(1);
    leave(fight);
    const state = deriveState(fight.events, authority);
    expect([state.holds, state.track?.runners.map((item) => item.pid)]).toEqual([[], ['guard']]);
    const booked = fight.book(emptyPlayState());
    expect(booked).toMatchObject({ damage: 5, exhaustion: strained });
    expect(booked.conditions ?? []).toEqual([]);
    // The pursuit ends without the character, and the hit is taken back
    fight.add({ t: 'chaseoff' });
    fight.add({ t: 'resolve', attack: seq, outcome: 'miss', amount: 0, override: true });
    fight.add({ t: 'end' });
    expect(fight.book(booked)).toMatchObject({ damage: 0, exhaustion: strained });
  });
});

describe('how far it is booked', () => {
  it('is said by its owner also after leaving, so a sheet that loses the fight books nothing twice', () => {
    const fight = begun();
    hit(fight);
    const last = leave(fight);
    // Nobody else says it
    report(fight, last, 'other-player');
    expect(deriveState(fight.events, authority).left[0].reported).toBe(0);
    report(fight, last);
    const state = deriveState(fight.events, authority);
    expect(state.left[0]).toMatchObject({ reported: last, pc: null });
    expect(state.combatants.map((item) => item.pid)).toEqual(['guard']);
    // Left the campaign and came back: the damage is on the sheet, the marker is gone
    expect(fight.book({ ...emptyPlayState(), damage: 5 }).damage).toBe(5);
  });

  it('counts once with two devices of the player', () => {
    const fight = begun();
    const seq = hit(fight);
    hold(fight);
    leave(fight);
    const start = emptyPlayState();
    const handle = (revision: number) => ({ key: new Uint8Array(32), keyVersion: 1, revision });
    const normalize = (state: CharacterPlayState) => normalizePlayState(state, limits);
    const meet = (base: CharacterPlayState, mine: CharacterPlayState, theirs: CharacterPlayState) =>
      catchUp({ base, unsure: [], repeated: () => false, handle: handle(1), mine: () => mine, normalize }, { value: theirs, handle: handle(2) });
    // Both book it at the same moment, one stores first
    const [one, other] = [fight.book(start), fight.book(start)];
    expect(meet(start, other, one)).toMatchObject({ value: { damage: 5 }, stored: true });
    // The one that stored books the correction, the other one still holds the hit
    fight.add({ t: 'resolve', attack: seq, outcome: 'miss', amount: 0, override: true });
    const corrected = fight.book(one);
    const caught = meet(one, one, corrected);
    expect(caught).toMatchObject({ value: { damage: 0 } });
    expect(fight.book(corrected)).toBe(corrected);
    // Both book the correction
    expect(meet(one, fight.book(one), corrected)).toMatchObject({ value: { damage: 0 }, stored: true });
  });

  it('can be handed over by a DM role: the result holds what happened before', () => {
    const fight = begun();
    hit(fight);
    leave(fight);
    fight.add({ t: 'end' });
    expect(fightResult(emptyPlayState(), limits, FIGHT, fight.events, authority, MIRA)).toMatchObject({ now: { hp: 20 }, after: { hp: 15 } });
  });
});
