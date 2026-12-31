/** Who joins a fight in a later round (plan 20261221/05, phase 6) */
import { describe, expect, it } from 'vitest';
import { arrivalRound, dueReserve, onTheWay, reserveJoins, roundsAway, tellsOfReserve } from '../arrivals';
import { en } from '../../../i18n/en';
import type { CampaignKeys } from '../../campaign/keys';
import { playerView, unveilEvent } from '../conceal';
import { describeEncounter } from '../describe';
import { parseDmEvent, parsePublicEvent, type DmEvent, type EncounterEvent, type JoinedCombatant, type PublicEvent } from '../events';
import { buildReport } from '../reportState';
import { appendEvents, EventCheckError } from '../sending';
import { decidedResult, deriveState, turnAfter } from '../state';
import { summarize } from '../summary';

const authority = { dmIds: new Set(['dm']), owners: new Map([['c1', 'player']]) };
const inits = (...rolls: [string, number][]): PublicEvent => ({ t: 'inits', rolls: rolls.map(([pid, value]) => ({ pid, value, dice: [value], mod: 0 })) });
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
  return { add, next, read, events, players: () => read(events.filter((entry) => entry.scope === 'all')) };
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
    course.add({ t: 'reserve', combatants: [{ ...wolf, arrives: 2 }], rolls: [{ pid: 'wolf', value: 20, dice: [18], mod: 2 }] }, 'dm', 'gm');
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
    const { add, next, read, players } = secret();
    expect(dueReserve(next())).toEqual([]);
    const last = next();
    const due = dueReserve(last);
    expect(due.map(({ item }) => item.pid)).toEqual(['wolf']);
    for (const event of reserveJoins(last, due)) {
      expect(parsePublicEvent(event)).toEqual(event);
      add(event);
    }
    expect(dueReserve(read())).toEqual([]);
    expect(turnAfter(players())).toEqual({ pid: 'wolf', round: 2 });
    next();
    for (const state of [read(), players()]) expect([state.round, state.turn, state.combatants.find((item) => item.pid === 'wolf')?.away]).toEqual([2, 'wolf', false]);
    expect(read().combatants.find((item) => item.pid === 'wolf')).toMatchObject({ stats: { ac: 12 }, hp: { hp: 11 } });
  });

  it('that was told too late comes in at once and acts when its place comes', () => {
    const { add, next, read, players } = secret();
    next();
    next();
    next();
    expect(read()).toMatchObject({ round: 2, turn: 'mira' });
    expect(read().reserve).toHaveLength(1);
    for (const event of reserveJoins(read(), dueReserve(read()))) add(event);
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
    const { add, read } = fight();
    if (known.length > 0) add({ t: 'join', combatants: bandits(...known) });
    add({ t: 'reserve', combatants: Object.entries(later).map(([number, arrives]) => ({ ...bandits(Number(number))[0], arrives })) }, 'dm', 'gm');
    const come = (...pids: string[]) => {
      for (const event of reserveJoins(read(), read().reserve.filter(({ item }) => pids.includes(item.pid)))) add(event);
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
    const { add, read } = fight();
    add({ t: 'reserve', combatants: [{ pid: 'x', name: '', side: 'enemies', kind: 'monster', hidden: true, arrives: 2 }] }, 'dm', 'gm');
    add({ t: 'stats', entries: [{ pid: 'x', ac: 12, hpMax: 11, initMod: 1, name: 'Assassin' }] }, 'dm', 'gm');
    const joins = reserveJoins(read(), read().reserve);
    expect(JSON.stringify(joins)).not.toContain('Assassin');
    for (const event of joins) add(event);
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
    expect(tellsOfReserve(reserveJoins(read(), read().reserve).map(all), read())).toBe(false);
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
    expect(parsePublicEvent({ t: 'join', combatants: [{ ...wolf, arrives: 10_001 }] })).toBeNull();
  });
});
