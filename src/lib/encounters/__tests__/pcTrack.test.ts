import { describe, expect, it } from 'vitest';
import { parsePublicEvent, type DmEvent, type EncounterEvent, type PublicEvent } from '../events';
import { bookEncounterChanges } from '../pcSync';
import { pcHitPoints } from '../pcTrack';
import { reactionTriggers } from '../reactions';
import { deriveState, type Combatant } from '../state';
import { summarize } from '../summary';
import { parseEncounterTrack, parseOwnChange } from '../../play/encounterTrack';
import { emptyPlayState, heal, isDead, longRest, parseEncounterMarker, parsePlayState, setExhaustion, setCurrentHp, type CharacterPlayState, type PlayLimits } from '../../play/state';

const DM = 'dm-user';
const PLAYER = 'player-user';
const BRAM = '01a24f67-bae7-77a8-bb61-c224b3b185b8';
const ENCOUNTER = '01a2425b-785b-7000-8000-0000000000e1';
const authority = { dmIds: new Set([DM]), owners: new Map([[BRAM, PLAYER]]) };
const limits: PlayLimits = { maxHp: 11, conModifier: 2, slots: [2, 0, 0, 0, 0, 0, 0, 0, 0], pact: null, hitDice: [], uses: [], freeCasts: [] };

let seq = 0;
const ev = (event: PublicEvent | DmEvent, authorId = DM): EncounterEvent => ({ seq: ++seq, authorId, scope: 'all', createdAt: '2026-12-16T10:00:00Z', event });

/** A fight with Bram and a goblin; Bram stands at `hp` before it starts */
function fight(): EncounterEvent[] {
  seq = 0;
  return [
    ev({ t: 'start', title: 'Ambush' }),
    ev({
      t: 'join',
      combatants: [
        { pid: 'bram', name: 'Bram', side: 'players', kind: 'pc', characterId: BRAM },
        { pid: 'g1', name: 'Goblin', side: 'enemies', kind: 'monster' },
      ],
    }),
    ev({ t: 'inits', rolls: [{ pid: 'bram', value: 15, dice: [13], mod: 2 }, { pid: 'g1', value: 10, dice: [8], mod: 2 }] }),
    ev({ t: 'turn', pid: 'bram', round: 1 }),
  ];
}

/** A goblin hit on Bram, resolved by a DM role; returns the attack's number */
function hit(list: EncounterEvent[], amount: number, critical = false): number {
  list.push(ev({ t: 'attack', pid: 'g1', target: 'bram', name: 'Scimitar', mode: 'normal', dice: [critical ? 20 : 15], mod: 4, damage: null }));
  const attack = seq;
  list.push(ev({ t: 'resolve', attack, outcome: 'hit', amount }));
  return attack;
}

const takeBack = (list: EncounterEvent[], attack: number) => list.push(ev({ t: 'resolve', attack, outcome: 'void', amount: 0, override: true }));
const laterTurns = (list: EncounterEvent[]) => list.push(ev({ t: 'turn', pid: 'g1', round: 1 }), ev({ t: 'turn', pid: 'bram', round: 2 }), ev({ t: 'turn', pid: 'g1', round: 2 }));

/** The owner's browser: books after every event, as it does while open */
function book(state: CharacterPlayState, list: EncounterEvent[]): CharacterPlayState {
  return bookEncounterChanges(state, limits, ENCOUNTER, list, authority, BRAM).state;
}

const dyingWith = (failures: number): CharacterPlayState => ({ ...emptyPlayState(), damage: 11, deathSaves: { successes: 0, failures } });

describe('taking back a death in the fight (S4, B1b)', () => {
  it('undoes death by damage at 0 hit points after later turns', () => {
    const list = fight();
    let state = book(dyingWith(2), list);
    const attack = hit(list, 3);
    state = book(state, list);
    expect(isDead(state)).toBe(true);
    laterTurns(list);
    state = book(state, list);
    takeBack(list, attack);
    state = book(state, list);
    expect(isDead(state)).toBe(false);
    expect(state.deathSaves).toEqual({ successes: 0, failures: 2 });
    expect(pcHitPoints(state, limits)).toMatchObject({ hp: 0, dying: true, dead: false });
  });

  it('undoes death by a critical hit at 0 hit points', () => {
    const list = fight();
    let state = book(dyingWith(1), list);
    const attack = hit(list, 4, true);
    state = book(state, list);
    expect(state.deathSaves.failures).toBe(3);
    laterTurns(list);
    takeBack(list, attack);
    state = book(state, list);
    expect(state.deathSaves).toEqual({ successes: 0, failures: 1 });
  });

  it('undoes death by massive damage', () => {
    const list = fight();
    let state = book(emptyPlayState(), list);
    const attack = hit(list, 25);
    state = book(state, list);
    expect(isDead(state)).toBe(true);
    laterTurns(list);
    takeBack(list, attack);
    state = book(state, list);
    expect(pcHitPoints(state, limits)).toMatchObject({ hp: 11, dying: false, dead: false, deathSaves: { successes: 0, failures: 0 } });
  });

  it('undoes death by three rolled failures when a DM role takes back one roll', () => {
    const list = fight();
    let state = book(emptyPlayState(), list);
    hit(list, 11);
    state = book(state, list);
    const rolls: number[] = [];
    for (const die of [5, 7, 3]) {
      list.push(ev({ t: 'deathsave', pid: 'bram', die }, PLAYER));
      rolls.push(seq);
      state = book(state, list);
    }
    expect(isDead(state)).toBe(true);
    laterTurns(list);
    // Players can't take back their own rolls
    list.push(ev({ t: 'pcundo', event: rolls[1] }, PLAYER));
    state = book(state, list);
    expect(isDead(state)).toBe(true);
    list.push(ev({ t: 'pcundo', event: rolls[1] }));
    state = book(state, list);
    expect(isDead(state)).toBe(false);
    expect(state.deathSaves).toEqual({ successes: 0, failures: 2 });
    // A taken back roll can't be taken back twice
    const before = deriveState(list, authority).accepted.length;
    list.push(ev({ t: 'pcundo', event: rolls[1] }));
    expect(deriveState(list, authority).accepted.length).toBe(before);
  });

  it('keeps what the owner did on the sheet when an older hit is taken back', () => {
    const list = fight();
    let state = book(emptyPlayState(), list);
    const first = hit(list, 6);
    state = book(state, list);
    // A potion on the sheet: +3
    state = heal(state, limits, 3);
    hit(list, 4);
    state = book(state, list);
    expect(pcHitPoints(state, limits).hp).toBe(4);
    takeBack(list, first);
    state = book(state, list);
    // 11 - 4, the potion healed nothing more than the maximum allows
    expect(pcHitPoints(state, limits).hp).toBe(7);
    expect(state.encounter?.track?.own).toEqual([{ after: first + 1, damage: -3 }]);
    expect(parsePlayState(state)).toEqual(state);
  });

  it('follows a corrected amount instead of booking a difference', () => {
    const list = fight();
    let state = book(emptyPlayState(), list);
    const attack = hit(list, 9);
    state = book(state, list);
    list.push(ev({ t: 'resolve', attack, outcome: 'half', amount: 4, override: true }));
    state = book(state, list);
    expect(pcHitPoints(state, limits).hp).toBe(7);
  });

  it('brings concentration back with the hit that ended it, and the save it asked for goes', () => {
    const list = fight();
    list.push(ev({ t: 'conc', pid: 'bram', on: true }, PLAYER));
    const graze = hit(list, 2);
    expect(deriveState(list, authority).combatants[0].concChecks).toEqual([10]);
    takeBack(list, graze);
    expect(deriveState(list, authority).combatants[0]).toMatchObject({ concentrating: true, concChecks: [] });

    const blow = hit(list, 11);
    list.push(ev({ t: 'pcstate', pid: 'bram', hp: 0, hpMax: 11, temp: 0, dying: true, dead: false, conditions: [], deathSaves: { successes: 0, failures: 0 }, applied: seq }, PLAYER));
    const ended = seq;
    list.push(ev({ t: 'cond', pid: 'g1', condition: 'frightened', on: false }));
    expect(deriveState(list, authority).combatants[0].concentrating).toBe(false);
    takeBack(list, blow);
    const state = deriveState(list, authority);
    expect(state.combatants[0]).toMatchObject({ concentrating: true, concBack: { at: seq, since: ended } });
    // The DM sees what changed since and can switch it back
    expect(state.conditionMarks.filter((mark) => mark.seq > ended && mark.seq <= seq)).toEqual([{ seq: ended + 1, pid: 'g1', condition: 'frightened', on: false }]);
  });

  it('keeps concentration lost when the hit is only lowered, or ended for another reason', () => {
    const list = fight();
    list.push(ev({ t: 'conc', pid: 'bram', on: true }, PLAYER));
    const attack = hit(list, 11);
    list.push(ev({ t: 'conc', pid: 'bram', on: false }, PLAYER));
    takeBack(list, attack);
    expect(deriveState(list, authority).combatants[0]).toMatchObject({ concentrating: false, concBack: null });
  });
});

describe('hit points a DM role sets (S4)', () => {
  const report = (hp: number, extra: Partial<{ dying: boolean; dead: boolean; failures: number; applied: number }> = {}): PublicEvent => ({
    t: 'pcstate',
    pid: 'bram',
    hp,
    hpMax: 11,
    temp: 0,
    dying: extra.dying ?? false,
    dead: extra.dead ?? false,
    conditions: [],
    deathSaves: { successes: 0, failures: extra.failures ?? 0 },
    ...(extra.applied !== undefined ? { applied: extra.applied } : {}),
  });

  it('shows the set at once and lets only a report that booked it replace it', () => {
    const list = fight();
    list.push(ev(report(11, { applied: 4 }), PLAYER));
    list.push(ev({ t: 'pcset', pid: 'bram', hp: 3 }));
    const set = seq;
    let item = deriveState(list, authority).combatants[0];
    expect(item).toMatchObject({ setPending: set, pc: { hp: 3, dying: false } });
    // A report sent before booking it (older clients send no `applied`) doesn't win
    list.push(ev(report(11), PLAYER), ev(report(11, { applied: set - 1 }), PLAYER));
    item = deriveState(list, authority).combatants[0];
    expect(item.pc?.hp).toBe(3);
    expect(item.pendingHp).toBeGreaterThan(0);
    list.push(ev(report(3, { applied: set }), PLAYER));
    item = deriveState(list, authority).combatants[0];
    expect(item).toMatchObject({ setPending: null, pendingHp: 0, pc: { hp: 3 } });
    // Players can't set
    list.push(ev({ t: 'pcset', pid: 'bram', hp: 11 }, PLAYER));
    expect(deriveState(list, authority).combatants[0].pc?.hp).toBe(3);
  });

  it('wins over what the owner changed before booking it, field by field', () => {
    const list = fight();
    let state = book({ ...emptyPlayState(), spentSlots: [1, 0, 0, 0, 0, 0, 0, 0, 0], notes: 'Keep the map' }, list);
    hit(list, 2);
    state = book(state, list);
    // The owner heals on the sheet and spends a slot, the DM sets meanwhile
    state = { ...setCurrentHp(state, limits, 10), spentSlots: [2, 0, 0, 0, 0, 0, 0, 0, 0] };
    list.push(ev({ t: 'pcset', pid: 'bram', hp: 5, temp: 4 }));
    state = book(state, list);
    expect(pcHitPoints(state, limits)).toMatchObject({ hp: 5, temp: 4 });
    expect(state.spentSlots[0]).toBe(2);
    expect(state.notes).toBe('Keep the map');
    // Later deltas count on top of the set
    hit(list, 6);
    state = book(state, list);
    expect(pcHitPoints(state, limits)).toMatchObject({ hp: 3, temp: 0 });
  });

  it('ends dying and death above 0, keeps death saves and Stable when they are set at 0', () => {
    const list = fight();
    let state = book(dyingWith(3), list);
    expect(isDead(state)).toBe(true);
    list.push(ev({ t: 'pcset', pid: 'bram', hp: 4 }));
    state = book(state, list);
    expect(pcHitPoints(state, limits)).toMatchObject({ hp: 4, dying: false, dead: false, deathSaves: { successes: 0, failures: 0 } });
    list.push(ev({ t: 'pcset', pid: 'bram', hp: 0, deathSaves: { successes: 3, failures: 1 } }));
    state = book(state, list);
    expect(pcHitPoints(state, limits)).toMatchObject({ hp: 0, dying: false, dead: false, deathSaves: { successes: 3, failures: 1 } });
    expect(deriveState(list, authority).combatants[0].pc).toMatchObject({ hp: 0, dying: false, dead: false });
  });

  it('ends concentration when it sets 0 hit points', () => {
    const list = fight();
    list.push(ev({ t: 'conc', pid: 'bram', on: true }, PLAYER));
    list.push(ev({ t: 'pcset', pid: 'bram', hp: 0 }));
    expect(deriveState(list, authority).combatants[0].concentrating).toBe(false);
  });

  it('replaces temporary hit points without stacking them', () => {
    const list = fight();
    let state = book({ ...emptyPlayState(), tempHp: 5, tempMax: 5 }, list);
    list.push(ev({ t: 'pcset', pid: 'bram', hp: 11, temp: 3 }));
    state = book(state, list);
    expect(state).toMatchObject({ tempHp: 3, tempMax: 5 });
  });

  it('lowers Exhaustion 6 only on request, and the revived character rests again', () => {
    const list = fight();
    let state = book(setExhaustion(emptyPlayState(), 6), list);
    list.push(ev({ t: 'pcset', pid: 'bram', hp: 6 }));
    state = book(state, list);
    expect(isDead(state)).toBe(true);
    list.push(ev({ t: 'pcset', pid: 'bram', hp: 6, lower: true }));
    state = book(state, list);
    expect(state.exhaustion).toBe(5);
    expect(isDead(state)).toBe(false);
    expect(longRest(state, limits)).toMatchObject({ damage: 0, exhaustion: 4 });
  });

  it('is taken back like any DM change', () => {
    const list = fight();
    let state = book(emptyPlayState(), list);
    list.push(ev({ t: 'pcset', pid: 'bram', hp: 2 }));
    const set = seq;
    state = book(state, list);
    list.push(ev({ t: 'pcundo', event: set }));
    state = book(state, list);
    expect(pcHitPoints(state, limits).hp).toBe(11);
    expect(deriveState(list, authority).combatants[0].setPending).toBeNull();
  });

  it('counts a revived character as standing, and asks it to react again', () => {
    const list = fight();
    list.push(ev(report(0, { dead: true, failures: 3, applied: 4 }), PLAYER));
    const own = (item: Combatant) => item.pid === 'bram';
    hit(list, 3);
    expect(reactionTriggers(deriveState(list, authority), own, 0)).toEqual([]);
    list.push(ev({ t: 'pcset', pid: 'bram', hp: 5 }));
    hit(list, 2);
    const state = deriveState(list, authority);
    expect(reactionTriggers(state, own, 0)).toHaveLength(1);
    list.push(ev({ t: 'end', result: 'victory' }));
    expect(summarize(deriveState(list, authority)).characters[0].outcome).toBe('standing');
  });
});

describe('formats of the track (S4)', () => {
  it('parses the new events strictly', () => {
    expect(parsePublicEvent({ t: 'pcset', pid: 'bram', hp: 4, temp: 2, deathSaves: { successes: 1, failures: 0 }, lower: true })).not.toBeNull();
    expect(parsePublicEvent({ t: 'pcset', pid: 'bram', hp: -1 })).toBeNull();
    expect(parsePublicEvent({ t: 'pcset', pid: 'bram', hp: 4, lower: false })).toBeNull();
    expect(parsePublicEvent({ t: 'pcset', pid: 'bram', hp: 4, deathSaves: { successes: 4, failures: 0 } })).toBeNull();
    expect(parsePublicEvent({ t: 'pcset', pid: 'bram', hp: 4, extra: 1 })).toBeNull();
    expect(parsePublicEvent({ t: 'pcundo', event: 12 })).toEqual({ t: 'pcundo', event: 12 });
    expect(parsePublicEvent({ t: 'pcundo', event: 0 })).toBeNull();
    const pcstate = { t: 'pcstate', pid: 'bram', hp: 4, hpMax: 11, temp: 0, dying: false, dead: false, conditions: [], deathSaves: { successes: 0, failures: 0 } };
    expect(parsePublicEvent(pcstate)).toEqual(pcstate);
    expect(parsePublicEvent({ ...pcstate, applied: 9 })).toEqual({ ...pcstate, applied: 9 });
    expect(parsePublicEvent({ ...pcstate, applied: -1 })).toBeNull();
  });

  it('keeps reading markers from before S4 and rejects malformed tracks', () => {
    expect(parseEncounterMarker({ id: ENCOUNTER, seq: 4 })).toEqual({ id: ENCOUNTER, seq: 4 });
    const fields = { damage: 2, tempHp: 0, tempMax: 0, deathSaves: { successes: 0, failures: 0 }, conditions: ['prone'], exhaustion: 0 };
    const track = { from: 0, start: fields, own: [{ after: 3, damage: -2, on: ['poisoned'] }], last: fields };
    expect(parseEncounterMarker({ id: ENCOUNTER, seq: 4, track })).toEqual({ id: ENCOUNTER, seq: 4, track });
    expect(parseEncounterTrack({ ...track, extra: 1 })).toBeNull();
    expect(parseEncounterTrack({ ...track, start: { ...fields, damage: -1 } })).toBeNull();
    expect(parseEncounterTrack({ ...track, own: Array(41).fill({ after: 1, damage: 1 }) })).toBeNull();
    expect(parseOwnChange({ after: 3 })).toBeNull();
    expect(parseOwnChange({ after: 3, damage: 0 })).toBeNull();
    expect(parseOwnChange({ after: 3, saves: { successes: 0, failures: 0 } })).toBeNull();
    expect(parseOwnChange({ after: 3, on: ['flying'] })).toBeNull();
    expect(parseOwnChange({ after: 3, saves: { successes: -1, failures: 2 } })).toEqual({ after: 3, saves: { successes: -1, failures: 2 } });
  });
});
