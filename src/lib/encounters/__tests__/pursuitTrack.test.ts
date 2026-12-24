import { describe, expect, it } from 'vitest';
import { emptyPlayState, longRest, longRestEndingDay, parsePlayState, setExhaustion, shortRest, type CharacterPlayState, type PlayLimits } from '../../play/state';
import { parsePublicEvent, type DmEvent, type EncounterEvent, type PublicEvent, type PursuitEvent, type RunEntry } from '../events';
import { bookNpcBuild } from '../npcSync';
import { bookEncounterChanges } from '../pcSync';
import { pursuitOdds } from '../pursuitOdds';
import { campaignPursuitRules, changedRules, DEFAULT_PURSUIT_RULES as rules, parsePursuitRules, parseRoundRules, roundRules } from '../pursuitRules';
import { frontRunner, freeSprints, grabSaveMode, isBreathless, isWithin, mayEscape, mayGrab, monsterBreath, nearestDistance, runGain, slipsAway, sprintDc, turnFeet } from '../pursuitTrack';
import { deriveState, pursuitStanding } from '../state';

const DM = 'dm-user';
const PLAYER = 'player-user';
const MIRA = '01a24f67-bae7-77a8-bb61-c224b3b185b8';
const NPC = '01a24f67-bae7-77a8-bb61-c224b3b18500';
const authority = { dmIds: new Set([DM]), owners: new Map([[MIRA, PLAYER]]) };
let seq = 0;
const ev = (event: PublicEvent | DmEvent, authorId = DM, scope: 'all' | 'gm' = 'all'): EncounterEvent => ({ seq: ++seq, authorId, scope, createdAt: '2026-12-24T10:00:00Z', event });
const at = (pid: string, position: number) => ({ pid, position });
/** Always the same dice for the same seed */
const seeded = (start: number) => {
  let state = start;
  return () => (state = (state * 48271) % 2147483647) / 2147483647;
};

describe('rules of the distance track', () => {
  it('counts free sprints from Proficiency Bonus and Constitution, at least 1', () => {
    expect(freeSprints(rules, { proficiency: 2, con: 1 })).toBe(3);
    expect(freeSprints(rules, { proficiency: 2, con: 0 })).toBe(2);
    expect(freeSprints(rules, { proficiency: 2, con: -3 })).toBe(1);
    expect(freeSprints({ sprintBase: 3 }, { proficiency: 6, con: 2 })).toBe(5);
    expect(monsterBreath({ proficiencyBonus: 2, abilities: { con: { score: 8 } } })).toEqual({ proficiency: 2, con: -1 });
    expect(monsterBreath({ abilities: { con: { score: 8 } } })).toBeNull();
    expect(monsterBreath({ proficiencyBonus: 2 })).toBeNull();
  });

  it('asks for a save after a sprint beyond the free ones, harder each time', () => {
    expect([1, 3, 4, 5].map((sprints) => sprintDc(rules, sprints, 3))).toEqual([null, null, 11, 12]);
  });

  it('moves by Speed and once more for each Dash, never with Speed 0', () => {
    expect(turnFeet(30, 0, [], 0)).toBe(30);
    expect(turnFeet(30, 1, [], 1)).toBe(50);
    expect(turnFeet(30, 0, [], 2)).toBe(90);
    expect(turnFeet(30, 0, ['grappled'], 1)).toBe(0);
    expect(turnFeet(0, 0, [], 1)).toBe(0);
    expect(turnFeet(10, 3, [], 1)).toBe(0);
  });

  it('adds the push, takes off what a complication costs, and nobody runs backwards', () => {
    expect(runGain(60, 10)).toBe(70);
    expect(runGain(60, 0, 30)).toBe(30);
    expect(runGain(20, 0, 30)).toBe(0);
  });

  it('ends the run when Exhaustion lowers the Speed to 10 feet or less', () => {
    expect(isBreathless(rules, 30, 3)).toBe(false);
    expect(isBreathless(rules, 30, 4)).toBe(true);
    // A slow creature isn't out of breath by nature
    expect(isBreathless(rules, 10, 0)).toBe(false);
  });

  it('finds the front runner and the distances', () => {
    const quarry = [at('mira', 70), at('tam', 120)];
    expect(frontRunner(quarry, [at('a', 10), at('b', 20)])?.pid).toBe('b');
    expect(frontRunner(quarry, [at('a', 20), at('b', 20)])?.pid).toBe('a');
    // Past the first quarry, close to the second
    expect(frontRunner(quarry, [at('a', 60), at('b', 118)])?.pid).toBe('b');
    expect(frontRunner(quarry, [])).toBeNull();
    expect(nearestDistance(quarry[0], [at('a', 10), at('b', 85)])).toBe(15);
    expect(nearestDistance(quarry[0], [])).toBeNull();
    expect(isWithin(at('a', 10), quarry[0], 60)).toBe(true);
    expect(isWithin(at('a', 9), quarry[0], 60)).toBe(false);
  });

  it('allows a grab only at the end of a sprint beside the quarry', () => {
    const quarry = at('mira', 70);
    expect(mayGrab(rules, true, at('a', 65), quarry)).toBe(true);
    expect(mayGrab(rules, true, at('a', 64), quarry)).toBe(false);
    expect(mayGrab(rules, false, at('a', 70), quarry)).toBe(false);
    expect(mayGrab({ sprintGrab: false }, true, at('a', 70), quarry)).toBe(false);
    expect(grabSaveMode(quarry, [at('a', 70), at('b', 40)])).toBe('advantage');
    expect(grabSaveMode(quarry, [at('a', 70), at('b', 65)])).toBe('normal');
  });

  it('allows an escape from the end of round 2 with 30 feet, against the best passive Perception', () => {
    expect(mayEscape(rules, 1, 90)).toBe(false);
    expect(mayEscape(rules, 2, 29)).toBe(false);
    expect(mayEscape(rules, 2, 30)).toBe(true);
    expect(mayEscape(rules, 2, null)).toBe(true);
    expect(slipsAway(12, [10, 12])).toBe(false);
    expect(slipsAway(13, [10, 12])).toBe(true);
    expect(slipsAway(1, [])).toBe(true);
  });
});

describe('balance of the defaults', () => {
  // Plan 05, section 4: a change of a default that ruins these shares fails here
  it.each([
    [rules.near, 1, 0.55],
    [rules.near, 4, 0.79],
    [rules.medium, 1, 0.35],
    [rules.medium, 4, 0.53],
    [rules.far, 1, 0.16],
    [rules.far, 4, 0.23],
  ])('from %i feet with %i pursuers', (distance, pursuers, share) => {
    const odds = pursuitOdds({ rules, distance, pursuers, random: seeded(7), plays: 20_000 });
    expect(Math.abs(odds.caught - share)).toBeLessThan(0.05);
    expect(odds.rounds).toBeGreaterThan(3.5);
    expect(odds.rounds).toBeLessThan(6);
    expect(odds.long).toBeLessThan(0.05);
  });

  it('lets the faster side win almost always', () => {
    expect(pursuitOdds({ rules, distance: 50, pursuers: 1, random: seeded(7), pursuerSpeed: 40 }).caught).toBeGreaterThan(0.75);
    expect(pursuitOdds({ rules, distance: 50, pursuers: 1, random: seeded(7), quarrySpeed: 40 }).caught).toBeLessThan(0.1);
  });
});

describe('numbers of a campaign', () => {
  it('stores only what differs and reads it back over the defaults', () => {
    const own = { ...rules, pushDc: 12, sprintBase: 3, sprintGrab: false };
    expect(changedRules(rules)).toEqual({});
    expect(changedRules(own)).toEqual({ pushDc: 12, sprintBase: 3, sprintGrab: false });
    expect(campaignPursuitRules({ encounters: { pursuit: changedRules(own) } })).toEqual(own);
    expect(campaignPursuitRules(null)).toEqual(rules);
    expect(campaignPursuitRules({ encounters: { pursuit: { pushDc: 99, near: 32, escapeRound: 3, other: 1 } } })).toEqual({ ...rules, escapeRound: 3 });
  });

  it('rejects missing, unknown and impossible values', () => {
    expect(parsePursuitRules({ ...rules })).toEqual(rules);
    expect(parsePursuitRules({ ...rules, extra: 1 })).toBeNull();
    expect(parsePursuitRules({ pushDc: 15 })).toBeNull();
    for (const wrong of [{ pushDc: 4 }, { near: 33 }, { far: 505 }, { sprintBase: 11 }, { sprintBase: 'con' }, { sprintGrab: 1 }, { escapeRound: 0 }, { strainDc: 10.5 }, { pushFeet: '10' }]) {
      expect(parsePursuitRules({ ...rules, ...wrong })).toBeNull();
    }
    expect(parseRoundRules(roundRules(rules))).toEqual(roundRules(rules));
    expect(parseRoundRules(rules)).toBeNull();
  });
});

// The fight: Mira flees from a guard and a hired blade
const runner = (pid: string, position: number, extra = {}) => ({ pid, at: position, speed: 30, breath: 2, ...extra });
const pursuit = (change: Partial<PursuitEvent> = {}): PursuitEvent => ({ t: 'pursuit', id: 'h1', quarry: ['mira'], pursuers: ['guard', 'blade'], runners: [runner('mira', 50), runner('guard', 0), runner('blade', 0)], rules: roundRules(rules), ...change });
const opening = (start: PursuitEvent = pursuit()): EncounterEvent[] => [
  ev({ t: 'start', title: 'Alley' }),
  ev({ t: 'join', combatants: [{ pid: 'mira', name: 'Mira', side: 'players', kind: 'pc', characterId: MIRA }, { pid: 'guard', name: 'Guard', side: 'enemies', kind: 'monster' }, { pid: 'blade', name: 'Hale', side: 'enemies', kind: 'npc' }] }),
  ev({ t: 'stats', entries: [{ pid: 'blade', ac: 12, hpMax: 20, initMod: 0, npcId: NPC }] }, DM, 'gm'),
  ev({ t: 'inits', rolls: [{ pid: 'mira', value: 18, dice: [18], mod: 0 }, { pid: 'guard', value: 10, dice: [10], mod: 0 }, { pid: 'blade', value: 5, dice: [5], mod: 0 }] }),
  ev(start),
  ev({ t: 'turn', pid: 'mira', round: 1 }),
];
const run = (entry: RunEntry | RunEntry[], round = 1, author = DM) => ev({ t: 'run', round, runs: [entry].flat() }, author);
const check = (die: number, mod = 0) => ({ mode: 'normal' as const, dice: [die], mod });
const turn = (pid: string, round: number) => ev({ t: 'turn', pid, round });
const placeOf = (events: EncounterEvent[], pid = 'mira') => deriveState(events, authority).track?.runners.find((item) => item.pid === pid);

describe('events of the distance track', () => {
  it('parses them strictly', () => {
    expect(parsePublicEvent(pursuit())).toEqual(pursuit());
    for (const wrong of [{ quarry: [] }, { pursuers: ['mira'] }, { runners: [runner('mira', 0), runner('mira', 5)] }, { runners: [runner('mira', 0, { breath: 0 })] }, { runners: [runner('mira', 0, { note: 1 })] }, { rules: {} }, { extra: 1 }]) {
      expect(parsePublicEvent({ ...pursuit(), ...wrong })).toBeNull();
    }
    const one = { t: 'run', round: 1, runs: [{ pid: 'mira', feet: 60, sprint: 'action', push: check(15) }] };
    expect(parsePublicEvent(one)).toEqual(one);
    for (const wrong of [{ feet: -5 }, { feet: 60, push: check(15) }, { feet: 60, sprint: 'free' }, { feet: 60, sprint: 'action', push: { mode: 'normal', dice: [3, 4], mod: 0 } }, { feet: 60, sprint: 'action', con: check(21) }, { feet: 30, speed: 90 }]) {
      expect(parsePublicEvent({ ...one, runs: [{ pid: 'mira', ...wrong }] })).toBeNull();
    }
    expect(parsePublicEvent({ ...one, runs: [] })).toBeNull();
    expect(parsePublicEvent({ ...one, runs: [one.runs[0], one.runs[0]] })).toBeNull();
  });

  it('places everyone and tells who is closest', () => {
    const events = [...opening(), run({ pid: 'mira', feet: 60, sprint: 'action', push: check(12, 3) }, 1, PLAYER), turn('guard', 1), run([{ pid: 'guard', feet: 60, sprint: 'action', push: check(14) }, { pid: 'blade', feet: 60, sprint: 'action', push: check(15) }])];
    const state = deriveState(events, authority);
    expect(state.track?.runners.map((item) => item.position)).toEqual([120, 60, 70]);
    expect(state.track?.runs[0]).toMatchObject({ pid: 'mira', round: 1, feet: 70, push: { total: 15, dc: 15, success: true }, strain: null });
    const standing = pursuitStanding(state, state.track!.pursuits[0]);
    expect(standing).toMatchObject({ round: 1, front: { pid: 'blade' }, quarry: [{ nearest: 50, mayEscape: false }] });
    expect(state.combatants.map((item) => item.spent)).toEqual([['action'], ['action'], ['action']]);
    const later = deriveState([...events, turn('mira', 2)], authority);
    expect(pursuitStanding(later, later.track!.pursuits[0])?.quarry[0].mayEscape).toBe(true);
  });

  it('ignores forged and impossible runs', () => {
    const start = opening();
    const still = (...events: EncounterEvent[]) => expect(placeOf([...start, ...events])?.position).toBe(50);
    still(run({ pid: 'mira', feet: 35 }, 1, PLAYER));
    still(run({ pid: 'mira', feet: 65, sprint: 'action' }, 1, PLAYER));
    still(run({ pid: 'mira', feet: 30 }, 1, 'intruder'));
    still(run({ pid: 'mira', feet: 30 }, 2, PLAYER));
    // Players run only on the own turn, and only the own character
    still(turn('guard', 1), run({ pid: 'mira', feet: 30 }, 1, PLAYER));
    expect(placeOf([...start, run({ pid: 'guard', feet: 0 }, 1, PLAYER)], 'guard')?.ran).toBe(0);
    expect(placeOf([...start, run([{ pid: 'mira', feet: 30 }, { pid: 'guard', feet: 30 }], 1, PLAYER)])?.position).toBe(50);
    // A save nobody owes
    still(run({ pid: 'mira', feet: 60, sprint: 'action', con: check(20) }, 1, PLAYER));
    // Once a round
    expect(placeOf([...start, run({ pid: 'mira', feet: 30 }, 1, PLAYER), run({ pid: 'mira', feet: 30 }, 1, PLAYER)])?.position).toBe(80);
    // Only DM roles start a pursuit
    expect(deriveState([...start.slice(0, 4), ev(pursuit(), PLAYER)], authority).track).toBeNull();
  });

  it('holds whoever has Speed 0, push included', () => {
    const held = [...opening(), ev({ t: 'cond', pid: 'mira', condition: 'grappled', on: true })];
    expect(placeOf([...held, run({ pid: 'mira', feet: 0, sprint: 'action', push: check(20) }, 1, PLAYER)])?.position).toBe(50);
    expect(placeOf([...opening(pursuit({ runners: [runner('mira', 50, { speed: 0 }), runner('guard', 0), runner('blade', 0)] })), run({ pid: 'mira', feet: 0, sprint: 'action', push: check(20) }, 1, PLAYER)])?.position).toBe(50);
  });

  it('drops runs of the defeated and pursuits with strangers', () => {
    const start = opening();
    expect(placeOf([...start, ev({ t: 'health', pid: 'guard', state: 'defeated' }), run({ pid: 'guard', feet: 30 })], 'guard')?.position).toBe(0);
    expect(deriveState(opening(pursuit({ pursuers: ['guard', 'ghost'] })), authority).track).toBeNull();
    expect(deriveState(opening(pursuit({ runners: [runner('mira', 50)] })), authority).track).toBeNull();
  });

  it('costs breath, then a save, then Speed, and ends the run', () => {
    const start = opening(pursuit({ runners: [runner('mira', 50, { breath: 1, exhaustion: 2 }), runner('guard', 0), runner('blade', 0)] }));
    // Exhaustion 2 from before: Speed 20
    const first = run({ pid: 'mira', feet: 40, sprint: 'action' }, 1, PLAYER);
    expect(placeOf([...start, run({ pid: 'mira', feet: 60, sprint: 'action' }, 1, PLAYER)])?.position).toBe(50);
    expect(placeOf([...start, first])).toMatchObject({ position: 90, sprints: 1, gained: 0 });
    const second = (con?: number) => run({ pid: 'mira', feet: 40, sprint: 'action', ...(con ? { con: check(con) } : {}) }, 2, PLAYER);
    // The second sprint owes a save of DC 11
    expect(placeOf([...start, first, turn('mira', 2), second()])?.position).toBe(90);
    expect(placeOf([...start, first, turn('mira', 2), second(11)])).toMatchObject({ position: 130, gained: 0, out: null });
    const failed = [...start, first, turn('mira', 2), second(10)];
    expect(placeOf(failed)).toMatchObject({ gained: 1, out: null });
    // Speed 15 now, DC 12; Exhaustion 4 leaves 10 feet
    const ended = [...failed, turn('mira', 3), run({ pid: 'mira', feet: 30, sprint: 'bonus', con: check(11) }, 3, PLAYER)];
    expect(placeOf(ended)).toMatchObject({ gained: 2, out: 3 });
    const state = deriveState(ended, authority);
    expect(state.track?.runs.at(-1)?.strain).toEqual({ total: 11, dc: 12, failed: true });
    expect(pursuitStanding(state, state.track!.pursuits[0])?.quarry).toEqual([]);
    expect(placeOf([...ended, turn('mira', 4), run({ pid: 'mira', feet: 10 }, 4, PLAYER)])?.position).toBe(160);
  });

  it('keeps places and breath when the pursuit changes, and leaves the track with it', () => {
    const events = [...opening(), run({ pid: 'mira', feet: 60, sprint: 'action' }, 1, PLAYER), ev(pursuit({ quarry: ['guard'], pursuers: ['mira'], runners: [runner('mira', 0)] }))];
    const state = deriveState(events, authority);
    expect(state.track?.pursuits).toEqual([{ id: 'h1', quarry: ['guard'], pursuers: ['mira'] }]);
    expect(placeOf(events)).toMatchObject({ position: 110, sprints: 1 });
    // The blade hunts nobody any more
    expect(placeOf([...events, run({ pid: 'blade', feet: 30 })], 'blade')?.position).toBe(0);
    const five = ['h2', 'h3', 'h4', 'h5'].map((id) => ev(pursuit({ id, runners: [] })));
    expect(deriveState([...events, ...five], authority).track?.pursuits).toHaveLength(4);
    expect(deriveState([...events, ev({ t: 'chaseoff' })], authority).track).toBeNull();
  });
});

describe('Exhaustion of a pursuit', () => {
  const limits: PlayLimits = { maxHp: 20, hitDice: [], slots: [], pact: 0, uses: [] } as never;
  const tired = (exhaustion: number, chased: number): CharacterPlayState => ({ ...emptyPlayState(), exhaustion, chased });
  const strained = () => {
    const start = opening(pursuit({ runners: [runner('mira', 50, { breath: 1 }), runner('guard', 0), runner('blade', 0, { breath: 1 })] }));
    const sprint = (pid: string, con?: number) => ({ pid, feet: 60, sprint: 'action' as const, ...(con ? { con: check(con) } : {}) });
    return [...start, run([sprint('mira'), sprint('blade')]), turn('mira', 2), run([sprint('mira', 2), sprint('blade', 2)], 2)];
  };

  it('is booked apart from other Exhaustion', () => {
    const events = strained();
    const booked = bookEncounterChanges(setExhaustion(emptyPlayState(), 2), limits, 'enc', events, authority, MIRA);
    expect(booked.state).toMatchObject({ exhaustion: 3, chased: 1 });
    expect(parsePlayState(JSON.parse(JSON.stringify({ ...booked.state, encounter: undefined })))).toMatchObject({ exhaustion: 3, chased: 1 });
    const npc = bookNpcBuild(emptyPlayState(), limits, 'enc', deriveState(events, authority), NPC);
    expect(npc.state).toMatchObject({ exhaustion: 1, chased: 1 });
  });

  it('stays gone after a rest when the fight books again', () => {
    const events = strained();
    const booked = bookEncounterChanges(setExhaustion(emptyPlayState(), 2), limits, 'enc', events, authority, MIRA).state;
    const rested = shortRest(booked, limits);
    expect(rested.exhaustion).toBe(2);
    expect(rested.chased).toBeUndefined();
    const again = bookEncounterChanges(rested, limits, 'enc', [...events, ev({ t: 'pchp', pid: 'mira', change: 'damage', amount: 5 })], authority, MIRA);
    expect(again.state).toMatchObject({ damage: 5, exhaustion: 2 });
    expect(again.state.chased).toBeUndefined();
  });

  it('ends with any rest, a Long Rest takes one more level', () => {
    expect(shortRest(tired(3, 2), limits).exhaustion).toBe(1);
    expect(shortRest(tired(2, 2), limits)).not.toHaveProperty('exhaustion');
    expect(shortRest(setExhaustion(emptyPlayState(), 2), limits).exhaustion).toBe(2);
    expect(longRest(tired(3, 1), limits).exhaustion).toBe(1);
    expect(longRest(tired(3, 1), limits)).not.toHaveProperty('chased');
    const thirsty = longRestEndingDay({ ...tired(3, 2), sustenance: { food: 9, water: 0, fasting: 0 } }, limits, { food: 1, water: 1 });
    expect(thirsty.state.exhaustion).toBe(2);
    // The dead don't rest
    expect(shortRest(tired(6, 2), limits).exhaustion).toBe(6);
  });

  it('never counts more than there is', () => {
    expect(setExhaustion(tired(3, 2), 1)).toMatchObject({ exhaustion: 1, chased: 1 });
    expect(setExhaustion(tired(3, 2), 0)).not.toHaveProperty('chased');
    expect(parsePlayState({ ...emptyPlayState(), exhaustion: 1, chased: 2 })).toBeNull();
    expect(parsePlayState({ ...emptyPlayState(), chased: 1 })).toBeNull();
    expect(parsePlayState({ ...emptyPlayState(), exhaustion: 1, chased: 0 })).toBeNull();
  });
});
