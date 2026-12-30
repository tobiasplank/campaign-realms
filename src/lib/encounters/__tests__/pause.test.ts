/**
 * Paused fights (plan 20261221_plan_next_stage/02_interface_polish.md,
 * phase 4, section 4.3): no damage counts twice after a pause, whatever
 * happened in between.
 */
import { describe, expect, it } from 'vitest';
import type { DmEvent, EncounterEvent, PublicEvent } from '../events';
import { bookNpcBuild, bookNpcStatBlock } from '../npcSync';
import { closedFights, withoutFights } from '../markers';
import { bookedThrough, bookEncounterChanges } from '../pcSync';
import { pcHitPoints } from '../pcTrack';
import { deriveState, type Authority, type EncounterPause } from '../state';
import { parseNpcStatBlockPlay, emptyStatBlockPlay } from '../../npcs/statBlock';
import { currentHp, emptyPlayState, longRest, parsePlayState, type CharacterPlayState, type PlayLimits } from '../../play/state';

const DM = 'dm-user';
const PLAYER = 'player-user';
const OTHER = 'other-user';
const BRAM = '01a24f67-bae7-77a8-bb61-c224b3b185b8';
const EDDA = '01a24f67-bae7-77a8-bb61-c224b3b18500';
const FIGHT_A = '01a2425b-785b-7000-8000-0000000000a1';
const FIGHT_B = '01a2425b-785b-7000-8000-0000000000b1';
const limits: PlayLimits = { maxHp: 30, conModifier: 2, slots: Array(9).fill(0), pact: null, hitDice: [], uses: [], freeCasts: [] };

const owners = new Map([[BRAM, PLAYER]]);
const dmIds = new Set([DM]);
const pause = (seq: number, over: Partial<EncounterPause> = {}): EncounterPause => ({ seq, pausedAt: '2026-12-01T20:00:00Z', resumedAt: '2026-12-08T18:00:00Z', dmIds, owners, ...over });
const authority = (...pauses: EncounterPause[]): Authority => ({ dmIds, owners, pauses });

/** A fight with Bram and a wolf; events get their numbers in order */
function fight(title = 'Ambush') {
  const events: EncounterEvent[] = [];
  const add = (event: PublicEvent | DmEvent, authorId = DM, scope: 'all' | 'gm' = 'all'): number => {
    events.push({ seq: events.length + 1, authorId, scope, createdAt: '2026-12-01T19:00:00Z', event });
    return events.length;
  };
  add({ t: 'start', title });
  add({
    t: 'join',
    combatants: [
      { pid: 'bram', name: 'Bram', side: 'players', kind: 'pc', characterId: BRAM },
      { pid: 'wolf', name: 'Wolf', side: 'enemies', kind: 'monster' },
    ],
  });
  return { events, add, hurt: (amount: number) => add({ t: 'pchp', pid: 'bram', change: 'damage', amount }) };
}

const book = (state: CharacterPlayState, id: string, events: readonly EncounterEvent[], auth: Authority) => bookEncounterChanges(state, limits, id, events, auth, BRAM).state;
const hp = (state: CharacterPlayState) => currentHp(state, limits);

describe('damage after a pause (4.3)', () => {
  it('counts each hit once when another fight ran in between', () => {
    const a = fight();
    a.hurt(5);
    let state = book(emptyPlayState(), FIGHT_A, a.events, authority());
    expect(hp(state)).toBe(25);
    const paused = pause(a.events.length);

    const b = fight('Wolves at the gate');
    b.hurt(3);
    state = book(state, FIGHT_B, b.events, authority());
    expect(hp(state)).toBe(22);
    expect(parsePlayState(state)).toEqual(state);

    // Resumed: nothing new, so nothing is booked
    expect(bookEncounterChanges(state, limits, FIGHT_A, a.events, authority(paused), BRAM).booked).toBe(0);
    a.hurt(2);
    state = book(state, FIGHT_A, a.events, authority(paused));
    expect(hp(state)).toBe(20);
    // And once more, as another page or a reload would
    expect(hp(book(state, FIGHT_A, a.events, authority(paused)))).toBe(20);
    // The other fight goes on afterwards
    b.hurt(1);
    expect(hp(book(state, FIGHT_B, b.events, authority()))).toBe(19);
  });

  it('starts from the values after a rest during the pause', () => {
    const a = fight();
    a.hurt(12);
    let state = book(emptyPlayState(), FIGHT_A, a.events, authority());
    const paused = pause(a.events.length);
    state = longRest(state, limits);
    expect(hp(state)).toBe(30);
    a.hurt(4);
    state = book(state, FIGHT_A, a.events, authority(paused));
    expect(hp(state)).toBe(26);
    expect(state.encounter?.track).toMatchObject({ from: paused.seq, own: [] });
    a.hurt(6);
    expect(hp(book(state, FIGHT_A, a.events, authority(paused)))).toBe(20);
  });

  it('books what the owner missed before the pause first, then the rest of the fight', () => {
    const a = fight();
    a.hurt(5);
    let state = book(emptyPlayState(), FIGHT_A, a.events, authority());
    const missed = a.hurt(7);
    const paused = pause(a.events.length, { resumedAt: null });
    expect(missed).toBe(paused.seq);
    // Owner opens the sheet while the fight is paused, then rests
    state = book(state, FIGHT_A, a.events, authority(paused));
    expect(hp(state)).toBe(18);
    state = longRest(state, limits);
    a.hurt(1);
    expect(hp(book(state, FIGHT_A, a.events, authority(pause(paused.seq))))).toBe(29);
  });

  it('books both sides of the pause at once when the owner was away the whole time', () => {
    const a = fight();
    a.hurt(5);
    const paused = pause(a.events.length);
    a.hurt(2);
    const later = pause(a.events.length);
    a.hurt(1);
    const state = book(emptyPlayState(), FIGHT_A, a.events, authority(paused, later));
    expect(hp(state)).toBe(22);
    expect(state.encounter?.track?.from).toBe(later.seq);
  });

  it('counts damage rolled after the pause for a hit before it', () => {
    const a = fight();
    const attack = a.add({ t: 'attack', pid: 'wolf', target: 'bram', name: 'Bite', mode: 'normal', dice: [15], mod: 4, damage: null, later: '1d6 + 2' });
    // The attack hits only after the pause: its place is before, its damage after
    a.hurt(3);
    let state = book(emptyPlayState(), FIGHT_A, a.events, authority());
    expect(hp(state)).toBe(27);
    const paused = pause(a.events.length);
    a.add({ t: 'resolve', attack, target: 'bram', outcome: 'hit', amount: 0 });
    a.add({ t: 'dmg', attack, target: 'bram', damage: { formula: '1d6 + 2', dice: [4], mod: 2 } });
    state = book(state, FIGHT_A, a.events, authority(paused));
    expect(hp(state)).toBe(21);
  });

  it('no longer takes back damage from before the pause', () => {
    const a = fight();
    const hit = a.hurt(5);
    const attack = a.add({ t: 'attack', pid: 'wolf', target: 'bram', name: 'Bite', mode: 'normal', dice: [15], mod: 4, damage: { formula: '1d4 + 4', dice: [2], mod: 4 } });
    a.add({ t: 'resolve', attack, target: 'bram', outcome: 'hit', amount: 6 });
    let state = book(emptyPlayState(), FIGHT_A, a.events, authority());
    const before = hp(state);
    const paused = pause(a.events.length);
    state = longRest(state, limits);
    a.add({ t: 'pcundo', event: hit });
    a.add({ t: 'resolve', attack, target: 'bram', outcome: 'void', amount: 0, override: true });
    expect(before).toBeLessThan(30);
    expect(deriveState(a.events, authority(paused)).pcEffects.some((effect) => effect.voided)).toBe(false);
    expect(hp(book(state, FIGHT_A, a.events, authority(paused)))).toBe(30);
    // Without a pause both corrections count
    expect(deriveState(a.events, authority()).pcEffects.some((effect) => effect.voided)).toBe(true);
  });

  it('trusts the last report when the play state lost its marker', () => {
    const a = fight();
    const hit = a.hurt(5);
    const state = book(emptyPlayState(), FIGHT_A, a.events, authority());
    a.add({ t: 'pcstate', pid: 'bram', applied: hit, ...pcHitPoints(state, limits) }, PLAYER);
    const paused = pause(a.events.length);
    const { encounter: _encounter, ...detached } = state;
    a.hurt(1);
    expect(hp(book(detached, FIGHT_A, a.events, authority(paused)))).toBe(24);
  });

  it('keeps the last booked event of every open fight and forgets ended ones', () => {
    let state = emptyPlayState();
    const ids = Array.from({ length: 10 }, (_, i) => `01a2425b-785b-7000-8000-0000000000${(10 + i).toString()}`);
    for (const id of ids) {
      const other = fight();
      other.hurt(1);
      state = book(state, id, other.events, authority());
    }
    expect(state.fights).toHaveLength(9);
    expect(bookedThrough(state, ids[0])).toBe(3);
    expect(parsePlayState(state)).toEqual(state);
    const b = fight();
    b.hurt(1);
    state = book(state, FIGHT_B, b.events, authority());
    state = withoutFights(state, closedFights(state, new Set([ids[0], ids[4], FIGHT_B])));
    expect(state.fights?.map((item) => item.id)).toEqual([ids[0], ids[4]]);
    expect(hp(state)).toBe(19);
    expect(parsePlayState({ ...state, fights: [{ id: ids[0], seq: 3, extra: 1 }] })).toBeNull();
    expect(parsePlayState({ ...state, fights: [{ id: ids[0], seq: 3 }, { id: ids[0], seq: 4 }] })).toBeNull();
  });
});

describe('NPCs over a pause', () => {
  const npcFight = () => {
    const a = fight();
    a.add({ t: 'join', combatants: [{ pid: 'edda', name: 'Edda', side: 'allies', kind: 'npc' }] });
    a.add({ t: 'stats', entries: [{ pid: 'edda', ac: 12, hpMax: 20, initMod: 1, npcId: EDDA }] }, DM, 'gm');
    return { ...a, harm: (amount: number) => a.add({ t: 'hp', pid: 'edda', change: 'damage', amount }, DM, 'gm') };
  };

  it('book each change once for both kinds of NPCs', () => {
    const a = npcFight();
    a.harm(5);
    const b = npcFight();
    b.harm(3);
    const derive = (events: readonly EncounterEvent[], ...pauses: EncounterPause[]) => deriveState(events, authority(...pauses));
    let build = bookNpcBuild(emptyPlayState(), limits, FIGHT_A, derive(a.events), EDDA).state;
    let block = bookNpcStatBlock(emptyStatBlockPlay(), 20, FIGHT_A, derive(a.events), EDDA).state;
    build = bookNpcBuild(build, limits, FIGHT_B, derive(b.events), EDDA).state;
    block = bookNpcStatBlock(block, 20, FIGHT_B, derive(b.events), EDDA).state;
    const paused = pause(a.events.length);
    a.harm(2);
    build = bookNpcBuild(build, limits, FIGHT_A, derive(a.events, paused), EDDA).state;
    block = bookNpcStatBlock(block, 20, FIGHT_A, derive(a.events, paused), EDDA).state;
    expect(build.damage).toBe(10);
    expect(block.damage).toBe(10);
    expect(parsePlayState(build)).toEqual(build);
    expect(parseNpcStatBlockPlay(block)).toEqual(block);
  });
});

describe('the fight after a pause', () => {
  it('waits for the owner to report and says what changed since', () => {
    const a = fight();
    const report = (hpNow: number, conditions: 'poisoned'[] = []) => a.add({ t: 'pcstate', pid: 'bram', hp: hpNow, hpMax: 30, temp: 0, dying: false, dead: false, conditions, deathSaves: { successes: 0, failures: 0 } }, PLAYER);
    report(12, ['poisoned']);
    const open = pause(a.events.length, { resumedAt: null });
    expect(deriveState(a.events, authority(open)).combatants.find((item) => item.pid === 'bram')?.awaiting).toBe(false);
    const paused = pause(open.seq);
    let state = deriveState(a.events, authority(paused));
    expect(state.combatants.find((item) => item.pid === 'bram')?.awaiting).toBe(true);
    expect(state.pauses.at(-1)?.changes).toEqual([{ pid: 'bram', before: expect.objectContaining({ hp: 12 }), after: null }]);
    report(30);
    report(29);
    state = deriveState(a.events, authority(paused));
    expect(state.combatants.find((item) => item.pid === 'bram')?.awaiting).toBe(false);
    expect(state.pauses.at(-1)?.changes[0]).toMatchObject({ before: { hp: 12, conditions: ['poisoned'] }, after: { hp: 30, conditions: [] } });
  });

  it('keeps past events of members who left, changed owners or lost the DM role', () => {
    const a = fight();
    a.hurt(5);
    a.add({ t: 'pcstate', pid: 'bram', hp: 25, hpMax: 30, temp: 0, dying: false, dead: false, conditions: [], deathSaves: { successes: 0, failures: 0 } }, PLAYER);
    const paused = pause(a.events.length);
    // A new Dungeon Master and a new owner; the former ones may do nothing more
    const now: Authority = { dmIds: new Set([OTHER]), owners: new Map([[BRAM, OTHER]]), pauses: [paused] };
    a.hurt(9);
    a.add({ t: 'giveup', pid: 'bram', on: true }, PLAYER);
    let state = deriveState(a.events, now);
    expect(state.title).toBe('Ambush');
    expect(state.combatants.find((item) => item.pid === 'bram')).toMatchObject({ pc: { hp: 25 }, gaveUp: false });
    expect(state.pcEffects).toHaveLength(1);
    a.add({ t: 'giveup', pid: 'bram', on: true }, OTHER);
    state = deriveState(a.events, now);
    expect(state.combatants.find((item) => item.pid === 'bram')?.gaveUp).toBe(true);
  });

  it('does not take back an action from before the pause', () => {
    const a = fight();
    a.add({ t: 'init', pid: 'bram', value: 15, mod: 2, dice: [13] });
    a.add({ t: 'turn', pid: 'bram', round: 1 });
    const act = a.add({ t: 'act', pid: 'bram', action: 'dodge' }, PLAYER);
    a.add({ t: 'withdraw', event: act }, PLAYER);
    expect(deriveState(a.events, authority()).acts).toHaveLength(0);
    const state = deriveState(a.events, authority(pause(act)));
    expect(state.acts).toHaveLength(1);
    expect(state.turn).toBe('bram');
  });
});
