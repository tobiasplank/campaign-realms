/** Who joins a fight in a later round (plan 20261221/05, phase 6) */
import { describe, expect, it } from 'vitest';
import { arrivalRound, dueReserve, onTheWay, reserveJoins, roundsAway, tellsOfReserve, moveArrival, movedArrivals, openNames, reserveNames } from '../arrivals';
import type { OutgoingEvent } from '../client';
import { en } from '../../../i18n/en';
import type { CampaignKeys } from '../../campaign/keys';
import { playerView, unveilEvent } from '../conceal';
import { describeEncounter } from '../describe';
import { revealFaction } from '../factionState';
import { parseDmEvent, parsePublicEvent, type DmEvent, type EncounterEvent, type JoinedCombatant, type PublicEvent } from '../events';
import { buildReport } from '../reportState';
import { appendEvents, checkEvents, EventCheckError, movesCourse } from '../sending';
import { decidedResult, deriveState, turnAfter } from '../state';
import type { Faction } from '../factions';
import { DEFAULT_PURSUIT_RULES, roundRules } from '../pursuitRules';
import type { Reserve } from '../stateTypes';
import { summarize } from '../summary';

const authority = { dmIds: new Set(['dm']), owners: new Map([['c1', 'player']]) };
const inits = (...rolls: [string, number][]): PublicEvent => ({ t: 'inits', rolls: rolls.map(([pid, value]) => ({ pid, value, dice: [value], mod: 0 })) });
const pidsOf = (reserve: readonly Reserve[]) => reserve.map(({ item }) => item.pid);
const wolf: JoinedCombatant = { pid: 'wolf', name: 'Wolf', side: 'enemies', kind: 'monster' };

/** Mira 18, Ogre 5; whoever comes later is added by the test */
function fight() {
  const events: EncounterEvent[] = [];
  const read = (list = events) => deriveState(list, authority);
  const add = (event: PublicEvent | DmEvent, authorId = 'dm', scope: 'all' | 'gm' = 'all') => {
    events.push({ seq: events.length + 1, authorId, scope, createdAt: '2026-12-31T10:00:00Z', event });
    return read();
  };
  add({ t: 'start', title: 'Bridge' });
  add({ t: 'join', combatants: [{ pid: 'mira', name: 'Mira', side: 'players', kind: 'pc', characterId: 'c1' }, { pid: 'ogre', name: 'Ogre', side: 'enemies', kind: 'monster' }] });
  add(inits(['mira', 18], ['ogre', 5]));
  const next = (authorId = 'dm') => {
    const state = read();
    const turn = turnAfter(state)!;
    return add({ t: 'turn', ...turn, ends: state.turnSeq }, authorId);
  };
  const say = (list: readonly OutgoingEvent[], authorId = 'dm') => {
    for (const { event, scope } of list) add(event, authorId, scope);
    return read();
  };
  return { add, say, next, read, events, players: () => read(events.filter((entry) => entry.scope === 'all')) };
}

describe('how long someone takes', () => {
  it('is there at once within one move, otherwise runs with a Dash each round', () => {
    expect([0, 30, 31, 60, 61, 120, 121].map((feet) => roundsAway(feet, 30))).toEqual([0, 0, 1, 1, 2, 2, 3]);
    expect(roundsAway(90, 40)).toBe(2);
    expect(roundsAway(10, 0)).toBeNull();
    expect(arrivalRound({ round: 0 }, 90, 30)).toBe(3);
    expect(arrivalRound({ round: 4 }, 60, 30)).toBe(5);
    expect(arrivalRound({ round: 4 }, 20, 30)).toBe(4);
  });
});

describe('reinforcements everyone knows of', () => {
  it('have no turn before their round and then act at their initiative', () => {
    const { add, next } = fight();
    add({ t: 'join', combatants: [{ ...wolf, arrives: 3 }] });
    const lobby = add(inits(['wolf', 20]));
    expect(onTheWay(lobby).map((item) => [item.pid, item.arrives])).toEqual([['wolf', 3]]);
    const turns = Array.from({ length: 6 }, () => next()).map((state) => `${state.round}:${state.turn}`);
    expect(turns).toEqual(['1:mira', '1:ogre', '2:mira', '2:ogre', '3:wolf', '3:mira']);
  });

  it('come in with the round, also when a player ends the last turn', () => {
    const { add, next } = fight();
    add({ t: 'order', pids: ['ogre', 'mira'] });
    add({ t: 'join', combatants: [{ ...wolf, arrives: 2 }] });
    add(inits(['wolf', 20]));
    next();
    next();
    const after = next('player');
    expect([after.round, after.turn]).toEqual([2, 'wolf']);
    expect(after.combatants.find((item) => item.pid === 'wolf')).toMatchObject({ away: false, arrives: null });
    expect(after.arrivals).toEqual([{ seq: after.turnSeq, pid: 'wolf', round: 2 }]);
  });

  it('can be sent for later, held back, or brought at once by DM roles only', () => {
    const { add, next } = fight();
    add({ t: 'join', combatants: [wolf] });
    add(inits(['wolf', 10]));
    next();
    const away = (state = add({ t: 'arrive', pids: ['wolf'], round: 3 })) => state.combatants.find((item) => item.pid === 'wolf')!;
    expect(away()).toMatchObject({ away: true, arrives: 3 });
    expect(away(add({ t: 'arrive', pids: ['wolf'], round: 1 }, 'player'))).toMatchObject({ away: true, arrives: 3 });
    expect(away(add({ t: 'arrive', pids: ['wolf'], round: null }))).toMatchObject({ away: true, arrives: null });
    expect(away(add({ t: 'arrive', pids: ['wolf'], round: 1 }))).toMatchObject({ away: false, arrives: null });
    // Whoever acts now would never end its turn
    expect(add({ t: 'arrive', pids: ['mira'], round: 4 }).combatants.find((item) => item.pid === 'mira')?.away).toBe(false);
  });

  it('never act twice in a round', () => {
    const { add, next } = fight();
    next();
    next();
    add({ t: 'arrive', pids: ['mira'], round: 1 });
    expect(next()).toMatchObject({ round: 2, turn: 'mira' });
  });

  it('keep the fight open while opponents are on the way, and count for nothing when they never came', () => {
    const { add, next } = fight();
    add({ t: 'join', combatants: [{ ...wolf, arrives: 9 }] });
    next();
    expect(decidedResult(add({ t: 'health', pid: 'ogre', state: 'defeated' }))).toBeNull();
    expect(decidedResult(add({ t: 'arrive', pids: ['wolf'], round: null }))).toBe('victory');
    add({ t: 'arrive', pids: ['wolf'], round: 9 });
    const ended = summarize(add({ t: 'end', result: 'victory' }));
    expect(ended.remaining).toEqual([]);
    expect(ended.defeated.map((item) => item.pid)).toEqual(['ogre']);
  });
});

describe('a secret reserve', () => {
  const secret = () => {
    const course = fight();
    course.add({ t: 'reserve', combatants: [{ ...wolf, arrives: 2, init: { value: 20, dice: [18], mod: 2 } }] }, 'dm', 'gm');
    course.add({ t: 'stats', entries: [{ pid: 'wolf', ac: 12, hpMax: 11, initMod: 2 }] }, 'dm', 'gm');
    return course;
  };

  it('is known to DM roles only', () => {
    const { read, players, events } = secret();
    expect(read().reserve).toMatchObject([{ item: { pid: 'wolf', arrives: 2, initiative: 20, stats: { ac: 12 } } }]);
    expect(read().combatants.map((item) => item.pid)).toEqual(['mira', 'ogre']);
    expect(players().reserve).toEqual([]);
    expect(playerView(read()).reserve).toEqual([]);
    expect(players().combatants.map((item) => item.pid)).toEqual(['mira', 'ogre']);
    expect(playerView(read()).combatants.map((item) => item.pid)).toEqual(['mira', 'ogre']);
    expect(JSON.stringify(events.filter((entry) => entry.scope === 'all'))).not.toContain('wolf');
  });

  it('is told with the last turn before its round, and then everyone has the same order', () => {
    const { say, next, read, players } = secret();
    expect(dueReserve(next())).toEqual([]);
    const last = next();
    const due = dueReserve(last);
    expect(due.map(({ item }) => item.pid)).toEqual(['wolf']);
    const joins = reserveJoins(last, pidsOf(due));
    // In one event, so nobody ever stands there without initiative
    expect(joins).toMatchObject([{ scope: 'all', event: { t: 'join', combatants: [{ pid: 'wolf', arrives: 2, init: { value: 20 } }] } }]);
    for (const { event } of joins) expect(parsePublicEvent(event)).toEqual(event);
    say(joins);
    expect(dueReserve(read())).toEqual([]);
    expect(turnAfter(players())).toEqual({ pid: 'wolf', round: 2 });
    next();
    for (const state of [read(), players()]) expect([state.round, state.turn, state.combatants.find((item) => item.pid === 'wolf')?.away]).toEqual([2, 'wolf', false]);
    expect(read().combatants.find((item) => item.pid === 'wolf')).toMatchObject({ stats: { ac: 12 }, hp: { hp: 11 } });
  });

  it('that was told too late comes in at once and acts when its place comes', () => {
    const { say, next, read, players } = secret();
    next();
    next();
    next();
    expect(read()).toMatchObject({ round: 2, turn: 'mira' });
    expect(read().reserve).toHaveLength(1);
    say(reserveJoins(read(), pidsOf(dueReserve(read()))));
    for (const state of [read(), players()]) expect(state.combatants.find((item) => item.pid === 'wolf')).toMatchObject({ away: false, arrives: null });
    next();
    expect(next()).toMatchObject({ round: 3, turn: 'wolf' });
  });

  it('gets another round without a word to players', () => {
    const { add, read, players } = secret();
    add({ t: 'arrive', pids: ['wolf', 'ogre'], round: 5 }, 'dm', 'gm');
    expect(read().reserve.map(({ item }) => [item.pid, item.arrives])).toEqual([['wolf', 5]]);
    expect(players().combatants.every((item) => !item.away)).toBe(true);
  });
});

describe('what could tell of a secret reserve', () => {
  const bandits = (...numbers: number[]): JoinedCombatant[] => numbers.map((number) => ({ pid: `b${number}`, name: `Bandit ${number}`, side: 'enemies', kind: 'monster' }));
  const course = (known: number[], later: Record<number, number>) => {
    const { add, say, read } = fight();
    if (known.length > 0) add({ t: 'join', combatants: bandits(...known) });
    add({ t: 'reserve', combatants: Object.entries(later).map(([number, arrives]) => ({ ...bandits(Number(number))[0], arrives })) }, 'dm', 'gm');
    const come = (...pids: string[]) => {
      say(reserveJoins(read(), pids));
      return read().combatants.filter((item) => item.name.startsWith('Bandit')).map((item) => [item.pid, item.name]);
    };
    return { add, read, come };
  };

  it('numbers leave no gap for those who are still to come', () => {
    const { come } = course([1, 2], { 3: 5, 4: 3 });
    expect(come('b4')).toEqual([['b1', 'Bandit 1'], ['b2', 'Bandit 2'], ['b4', 'Bandit 3']]);
    expect(come('b3').at(-1)).toEqual(['b3', 'Bandit 4']);
    expect(course([], { 1: 3, 2: 5 }).come('b1')).toEqual([['b1', 'Bandit']]);
    expect(course([], { 1: 3, 2: 3 }).come('b1', 'b2')).toEqual([['b1', 'Bandit 1'], ['b2', 'Bandit 2']]);
    expect(course([1, 2], { 3: 3 }).come('b3').at(-1)).toEqual(['b3', 'Bandit 3']);
  });

  it('nor does the name of one who was hidden and shows itself', () => {
    const { add, read } = course([1], { 2: 5 });
    add({ t: 'join', combatants: [{ pid: 'b3', name: '', side: 'enemies', kind: 'monster', hidden: true }] });
    expect(unveilEvent(add({ t: 'stats', entries: [{ pid: 'b3', ac: 12, hpMax: 11, initMod: 1, name: 'Bandit 3' }] }, 'dm', 'gm'), 'b3')).toMatchObject({ name: 'Bandit 2' });
    expect(read().combatants.find((item) => item.pid === 'b3')?.name).toBe('Bandit 3');
  });

  it('one that joins hidden keeps its name for DM roles', () => {
    const { add, say, read } = fight();
    add({ t: 'reserve', combatants: [{ pid: 'x', name: '', side: 'enemies', kind: 'monster', hidden: true, arrives: 2 }] }, 'dm', 'gm');
    add({ t: 'stats', entries: [{ pid: 'x', ac: 12, hpMax: 11, initMod: 1, name: 'Assassin' }] }, 'dm', 'gm');
    const joins = reserveJoins(read(), ['x']);
    expect(JSON.stringify(joins)).not.toContain('Assassin');
    say(joins);
    expect(read().combatants.find((item) => item.pid === 'x')).toMatchObject({ name: 'Assassin', hidden: true, stats: { ac: 12 } });
  });

  it('no event for everyone may name one before it joins', async () => {
    const { read } = course([1], { 2: 5 });
    const all = (event: PublicEvent) => ({ scope: 'all' as const, event });
    for (const event of [{ t: 'health', pid: 'b2', state: 'defeated' }, { t: 'order', pids: ['mira', 'b2'] }, { t: 'arrive', pids: ['b2'], round: 3 }, { t: 'belong', faction: 'f', pids: ['b2'] }] satisfies PublicEvent[]) {
      expect(tellsOfReserve([all(event)], read())).toBe(true);
      expect(tellsOfReserve([{ scope: 'gm', event: event as unknown as DmEvent }], read())).toBe(false);
    }
    expect(tellsOfReserve([all({ t: 'health', pid: 'b1', state: 'defeated' })], read())).toBe(false);
    expect(tellsOfReserve(reserveJoins(read(), ['b2']), read())).toBe(false);
    await expect(appendEvents('c', 'e', {} as CampaignKeys, [all({ t: 'health', pid: 'b2', state: 'defeated' })], read())).rejects.toThrow(EventCheckError);
  });

  it('it is no opponent in the end, and until then only DM roles know why the fight goes on', () => {
    const { add, next, read, players } = fight();
    add({ t: 'reserve', combatants: [{ ...wolf, arrives: 9 }] }, 'dm', 'gm');
    next();
    add({ t: 'health', pid: 'ogre', state: 'defeated' });
    expect([decidedResult(read()), decidedResult(players())]).toEqual([null, 'victory']);
    const ended = summarize(add({ t: 'end', result: 'victory' }));
    expect(JSON.stringify(ended)).not.toContain('wolf');
    expect(JSON.stringify(buildReport(read()))).not.toContain('Wolf');
  });

  it('a new round, or none, is no line in the log', () => {
    const { add, events } = fight();
    add({ t: 'join', combatants: [{ ...wolf, arrives: 5 }] });
    const lines = () => describeEncounter(events, authority, { ...en.cockpitChat.encounter, ...en.fightLines }, {}, {}).length;
    const before = lines();
    add({ t: 'arrive', pids: ['wolf'], round: 7 });
    add({ t: 'arrive', pids: ['wolf'], round: null });
    expect(lines()).toBe(before);
  });
});

describe('whoever comes later is in the fight for good', () => {
  const wolfOf = (state: ReturnType<ReturnType<typeof fight>['read']>) => state.combatants.find((item) => item.pid === 'wolf')!;

  it('also when the last one of the round is taken out on its turn', () => {
    const { add, next, players } = fight();
    add({ t: 'join', combatants: [{ ...wolf, arrives: 2, init: { value: 20, dice: [18], mod: 2 } }] });
    next();
    expect(next().turn).toBe('ogre');
    const after = add({ t: 'leave', pid: 'ogre' });
    for (const state of [after, players()]) {
      expect([state.round, state.turn]).toEqual([2, 'wolf']);
      expect(wolfOf(state)).toMatchObject({ away: false, arrives: null, there: true });
      expect(state.arrivals).toHaveLength(1);
    }
  });

  it('and a pursuit is stronger than the round it was to come in', () => {
    const { add, next } = fight();
    add({ t: 'join', combatants: [{ ...wolf, arrives: 6, init: { value: 1, dice: [1], mod: 0 } }] });
    next();
    const run = (pid: string, at: number) => ({ pid, at, speed: 30, breath: 5 });
    const chased = add({ t: 'pursuit', id: 'p', quarry: ['wolf'], pursuers: ['mira'], runners: [run('wolf', 60), run('mira', 0)], rules: roundRules({ ...DEFAULT_PURSUIT_RULES }) });
    expect(wolfOf(chased)).toMatchObject({ away: false, arrives: null, there: true });
    let state = add({ t: 'chaseoff', fates: [{ pid: 'wolf', fate: 'escaped' }], fight: true });
    expect(wolfOf(state)).toMatchObject({ away: true, arrives: null });
    for (let turn = 0; turn < 14; turn++) state = next();
    expect(state.round).toBeGreaterThan(6);
    expect(wolfOf(state).away).toBe(true);
    expect(summarize(add({ t: 'end', result: 'victory' })).fled.map((item) => item.pid)).toEqual(['wolf']);
  });

  it('beaten before it was sent for later it still counts, and nobody waits for it', () => {
    const { add, next } = fight();
    add({ t: 'join', combatants: [wolf] });
    add(inits(['wolf', 10]));
    next();
    for (const pid of ['wolf', 'ogre']) add({ t: 'health', pid, state: 'defeated' });
    expect(decidedResult(add({ t: 'arrive', pids: ['wolf'], round: 5 }))).toBe('victory');
    expect(summarize(add({ t: 'end', result: 'victory' })).defeated.map((item) => item.pid).sort()).toEqual(['ogre', 'wolf']);
  });

  it('one that was announced and held back never was there', () => {
    const { add, next } = fight();
    add({ t: 'join', combatants: [{ ...wolf, arrives: 5 }] });
    next();
    add({ t: 'arrive', pids: ['wolf'], round: null });
    const ended = summarize(add({ t: 'end', result: 'victory' }));
    expect([...ended.remaining, ...ended.fled, ...ended.defeated].map((item) => item.pid)).toEqual(['ogre']);
  });

  it('to come now means nothing to those who are there', () => {
    const { add, next } = fight();
    next();
    const state = add({ t: 'arrive', pids: ['ogre'], round: 1 });
    expect(state.arrivals).toEqual([]);
    expect(state.combatants.find((item) => item.pid === 'ogre')?.away).toBe(false);
  });
});

describe('two DM roles at once', () => {
  const both = () => {
    const course = fight();
    const one = (number: number) => ({ ...wolf, pid: `b${number}`, name: `Bandit ${number}` });
    course.add({ t: 'join', combatants: [one(1)] });
    course.add({ t: 'reserve', combatants: [{ ...one(2), arrives: 2 }, { ...one(3), arrives: 3 }] }, 'dm', 'gm');
    return course;
  };

  it('never give one name twice', () => {
    const { say, read, players, events } = both();
    const before = read();
    const [first, second] = [reserveJoins(before, ['b2']), reserveJoins(before, ['b3'])];
    say(first);
    say(second);
    for (const state of [read(), players()]) expect(state.combatants.filter((item) => item.name.startsWith('Bandit')).map((item) => item.name).sort()).toEqual(['Bandit 1', 'Bandit 2', 'Bandit 3']);
    expect(describeEncounter(events, authority, { ...en.cockpitChat.encounter, ...en.fightLines }, {}, {}).at(-1)?.text).toContain('Bandit 3');
  });

  it('keep the round one of them set while the other announced it, in whatever order', () => {
    for (const order of [0, 1]) {
      const { add, say, next, read, players } = both();
      next();
      const before = read();
      const steps = [() => say(moveArrival(before, ['b2'], 5)), () => say(reserveJoins(before, ['b2']))];
      steps[order]();
      steps[1 - order]();
      expect(movedArrivals(read())).toEqual([{ t: 'arrive', pids: ['b2'], round: 5 }]);
      expect(playerView(read()).moved).toEqual([]);
      for (const event of movedArrivals(read())) add(event);
      expect(movedArrivals(read())).toEqual([]);
      for (const state of [read(), players()]) expect(state.combatants.find((item) => item.pid === 'b2')).toMatchObject({ away: true, arrives: 5 });
    }
  });

  it('forget a round set meanwhile once it is in the fight or out of it another way', () => {
    const set = () => {
      const course = both();
      course.next();
      const before = course.read();
      course.say(reserveJoins(before, ['b2']));
      expect(movedArrivals(course.say(moveArrival(before, ['b2'], 7)))).toHaveLength(1);
      return course;
    };
    const back = set();
    expect(back.add({ t: 'away', pid: 'b2', on: false }).moved).toEqual([]);
    const chase = set();
    const run = (pid: string, at: number) => ({ pid, at, speed: 30, breath: 5 });
    expect(chase.add({ t: 'pursuit', id: 'p', quarry: ['b2'], pursuers: ['mira'], runners: [run('b2', 60), run('mira', 0)], rules: roundRules({ ...DEFAULT_PURSUIT_RULES }) }).moved).toEqual([]);
    expect(movedArrivals(chase.add({ t: 'chaseoff', fates: [{ pid: 'b2', fate: 'escaped' }], fight: true }))).toEqual([]);
    // Set by an outdated window after all that
    expect(movedArrivals(chase.say(moveArrival(both().read(), ['b2'], 7)))).toEqual([]);
    const gone = set();
    expect(gone.add({ t: 'leave', pid: 'b2' }).moved).toEqual([]);
  });

  it('bring one at once without a doubt about its round', () => {
    const { say, next, read, players } = both();
    next();
    const events = reserveJoins(read(), ['b3'], 1);
    expect(events.map(({ scope, event }) => `${scope}:${event.t}`)).toEqual(['gm:arrive', 'all:join']);
    say(events);
    expect(movedArrivals(read())).toEqual([]);
    for (const state of [read(), players()]) expect(state.combatants.find((item) => item.pid === 'b3')).toMatchObject({ away: false, there: true });
  });

  it('announce nothing from an outdated fight', () => {
    expect(movesCourse([{ scope: 'all', event: { t: 'join', combatants: [wolf] } }])).toBe(true);
    expect(movesCourse([{ scope: 'all', event: { t: 'arrive', pids: ['wolf'], round: 2 } }])).toBe(true);
  });
});

describe('what DM roles prepare', () => {
  it('counts everyone once in a large fight', () => {
    const many = (count: number, key: string) => Array.from({ length: count }, (_, index): JoinedCombatant => ({ ...wolf, pid: `${key}${index}` }));
    const joins = [{ scope: 'all' as const, event: { t: 'join' as const, combatants: many(40, 'r') } }];
    const present = (count: number) => new Set([...many(count, 'a'), ...many(40, 'r')].map((item) => item.pid));
    expect(() => checkEvents(joins, present(60))).not.toThrow();
    expect(() => checkEvents(joins, present(81))).toThrow(EventCheckError);
  });

  it('may choose when players learn of a reserve', () => {
    const { add, next, read } = fight();
    add({ t: 'reserve', combatants: [{ ...wolf, arrives: 2 }] }, 'dm', 'gm');
    next();
    next();
    expect([dueReserve(read(), 'turnBefore').length, dueReserve(read(), 'round').length]).toEqual([1, 0]);
    next();
    expect(dueReserve(read(), 'round')).toHaveLength(1);
  });

  it('has a name for everyone in the list and open names without a gap from the start', () => {
    const { add, read } = fight();
    const one = (number: number) => ({ ...wolf, pid: `w${number}`, name: `Wolf ${number}` });
    add({ t: 'reserve', combatants: [{ ...one(2), arrives: 2 }] }, 'dm', 'gm');
    expect([...openNames(read(), [one(1), one(3)]).values()]).toEqual(['Wolf 1', 'Wolf 2']);
    add({ t: 'join', combatants: [one(1), { ...one(3), name: 'Wolf 2' }] });
    expect([...reserveNames(read())]).toEqual([['w2', 'Wolf 3']]);
  });

  it('brings its faction along', () => {
    const { add, say, read, players } = fight();
    add({ t: 'factions', factions: [{ id: 'us', name: 'Party', side: 'players' }, { id: 'pack', name: 'Pack', side: 'enemies' }] as Faction[] });
    add({ t: 'reserve', combatants: [{ ...wolf, arrives: 2 }] }, 'dm', 'gm');
    say(reserveJoins(read(), ['wolf']));
    for (const state of [read(), players()]) expect(state.combatants.find((item) => item.pid === 'wolf')).toMatchObject({ faction: { id: 'pack' }, camp: 'foe' });
  });

  it('and says nothing of one players don’t know', () => {
    const { add, say, read, players } = fight();
    add({ t: 'factions', factions: [{ id: 'us', name: 'Party', side: 'players' }] as Faction[] });
    add({ t: 'factions', factions: [{ id: 'cult', name: 'Cult', side: 'enemies' }] as Faction[] }, 'dm', 'gm');
    // Prepared as an opponent with a picture; only DM roles know why
    add({ t: 'reserve', combatants: [{ ...wolf, image: { art: 'monster-beast' }, arrives: 2 }] }, 'dm', 'gm');
    add({ t: 'belong', faction: 'cult', pids: ['wolf'] }, 'dm', 'gm');
    const joins = reserveJoins(read(), ['wolf']);
    for (const word of ['cult', 'Wolf', 'enemies', 'beast']) expect(JSON.stringify(joins)).not.toContain(word);
    for (const { event } of joins) expect(parsePublicEvent(event)).toEqual(event);
    say(joins);
    expect(read().combatants.find((item) => item.pid === 'wolf')).toMatchObject({ name: 'Wolf', image: { art: 'monster-beast' }, side: 'enemies', faction: { id: 'cult' }, camp: 'foe' });
    expect(players().combatants.find((item) => item.pid === 'wolf')).toMatchObject({ name: '', image: null, hidden: true, faction: null, side: 'neutral' });
    say(revealFaction(read(), 'cult'));
    expect(players().combatants.find((item) => item.pid === 'wolf')).toMatchObject({ name: 'Wolf', hidden: false, side: 'enemies', camp: 'foe' });
  });
});

describe('the events', () => {
  it('are read strictly', () => {
    const arrive = { t: 'arrive', pids: ['wolf'], round: 3 };
    expect(parsePublicEvent(arrive)).toEqual(arrive);
    expect(parseDmEvent({ ...arrive, round: null })).toEqual({ ...arrive, round: null });
    for (const wrong of [{ pids: [] }, { pids: ['wolf', 'wolf'] }, { round: 0 }, { round: 1.5 }, { round: undefined }, { more: 1 }]) expect(parsePublicEvent({ ...arrive, ...wrong })).toBeNull();
    const reserve = { t: 'reserve', combatants: [{ ...wolf, arrives: 2 }] };
    expect(parseDmEvent(reserve)).toEqual(reserve);
    // Players must know when their own character comes later, and nobody waits without a round
    for (const item of [wolf, { ...wolf, arrives: 0 }, { pid: 'mira', name: 'Mira', side: 'players', kind: 'pc', arrives: 2 }]) expect(parseDmEvent({ t: 'reserve', combatants: [item] })).toBeNull();
    expect(parsePublicEvent(reserve)).toBeNull();
    const init = { value: 14, dice: [12], mod: 2 };
    expect(parsePublicEvent({ t: 'join', combatants: [{ ...wolf, arrives: 2, init }] })).not.toBeNull();
    // Whoever is there from the start rolls in the lobby
    for (const item of [{ ...wolf, init }, { ...wolf, arrives: 2, init: { ...init, value: 15 } }, { ...wolf, arrives: 2, init: { ...init, pid: 'wolf' } }]) expect(parsePublicEvent({ t: 'join', combatants: [item] })).toBeNull();
    expect(parsePublicEvent({ t: 'join', combatants: [{ ...wolf, arrives: 10_001 }] })).toBeNull();
  });
});
