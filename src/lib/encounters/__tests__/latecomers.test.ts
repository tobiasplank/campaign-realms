/** Participants who are prepared to come in a later round (plan 20261221/05, phase 6) */
import { describe, expect, it } from 'vitest';
import { en } from '../../../i18n/en';
import { bringNow, dueArrivals, dueReserve, moveArrival, onTheWay, reservedCombatants, reserveJoins, reserveNames, tellsOfReserve } from '../arrivals';
import type { OutgoingEvent } from '../client';
import type { PreparedFaction } from '../factions';
import { playerView } from '../conceal';
import { announcedAtFirst, moveSome, withArrival } from '../latecomers';
import { buildLaunch, type LaunchContext } from '../launch';
import { joiningEvents, launchEvents } from '../launchEvents';
import { buildEncounterPayload, draftOf, parseEncounterPayload, parseParticipant, type EncounterPayload, type PreparedParticipant } from '../prepared';
import { DEFAULT_PURSUIT } from '../pursuit';
import { deriveState } from '../state';
import { surpriseSeats } from '../surprise';

const BRAM = '01a24f67-bae7-77a8-bb61-c224b3b185b8';
const bandit = (key: string, change: Partial<PreparedParticipant> = {}): PreparedParticipant => ({ key, source: 'srd', ref: 'bandit', count: 2, side: 'enemies', ...change });
const bram = (change: Partial<PreparedParticipant> = {}): PreparedParticipant => ({ key: 'bram', source: 'pc', ref: BRAM, count: 1, side: 'players', ...change });
const payloadOf = (participants: PreparedParticipant[], change: Partial<EncounterPayload> = {}): EncounterPayload => ({ v: 1, name: 'Bridge', participants, ...change });
const context: LaunchContext = {
  names: new Map([['srd:bandit', 'Bandit'], ['srd:ogre', 'Ogre'], [`pc:${BRAM}`, 'Bram']]),
  creatureStats: new Map(),
  partyMembers: new Map(),
  characters: new Set([BRAM]),
  surprised: new Set(['known#1', 'secret#1', `pc:${BRAM}`]),
  unknownName: 'Unknown',
  srdStats: () => Promise.resolve({ ac: 12, hpMax: 11, initMod: 1 }),
};
const authority = { dmIds: new Set(['dm']), owners: new Map([[BRAM, 'player']]) };
const read = (events: readonly OutgoingEvent[], scopes = ['all', 'gm']) => deriveState(events.map(({ event, scope }, index) => ({ seq: index + 1, authorId: 'dm', createdAt: '2026-12-31T10:00:00Z', scope, event })).filter((entry) => scopes.includes(entry.scope)), authority);
const launched = async (payload: EncounterPayload) => launchEvents({ payload, built: await buildLaunch(payload.participants, context), kinds: null, sideNames: en.encounters.sides, graph: null, difficulty: null, reward: { mode: 'manual', groups: [] } });
const namesOf = (items: readonly { name: string }[]) => items.map((item) => item.name).sort();

describe('the stored round', () => {
  it('is read with and without the announcement', () => {
    expect(parseParticipant(bandit('a', { arrives: 3 }))).toEqual(bandit('a', { arrives: 3 }));
    expect(parseParticipant(bandit('a', { arrives: 3, announced: true }))).toEqual(bandit('a', { arrives: 3, announced: true }));
    expect(parseParticipant(bram({ arrives: 2 }))).toEqual(bram({ arrives: 2 }));
  });

  it('is refused where it says nothing', () => {
    for (const arrives of [1, 0, 100, 2.5, '3', null]) expect(parseParticipant({ ...bandit('a'), arrives })).toBeNull();
    expect(parseParticipant({ ...bandit('a'), announced: true })).toBeNull();
    expect(parseParticipant({ ...bandit('a', { arrives: 3 }), announced: false })).toBeNull();
    expect(parseParticipant(bram({ arrives: 3, announced: true }))).toBeNull();
  });

  it('goes with the draft, but not into a pursuit', () => {
    const payload = payloadOf([bandit('a', { arrives: 3, announced: true })]);
    expect(buildEncounterPayload(draftOf(payload))?.participants).toEqual(payload.participants);
    expect(buildEncounterPayload({ ...draftOf(payload), pursuit: DEFAULT_PURSUIT })?.participants).toEqual([bandit('a')]);
    expect(parseEncounterPayload(payload)).toEqual(payload);
  });
});

describe('who comes later', () => {
  it('is a secret only among the opponents, and never a character', () => {
    expect(announcedAtFirst({ source: 'srd', side: 'enemies' })).toBe(false);
    expect(announcedAtFirst({ source: 'npc', side: 'allies' })).toBe(true);
    expect(announcedAtFirst({ source: 'party', side: 'enemies' })).toBe(true);
    expect(withArrival(bram(), { round: 3, announced: true })).toEqual(bram({ arrives: 3 }));
  });

  it('can be a part of a group, and stands with the rest again when it comes with it', () => {
    const key = () => 'new';
    const some = moveSome([bandit('a', { count: 5 })], 'a', 2, { round: 3, announced: false }, key);
    expect(some).toEqual([bandit('a', { count: 3 }), bandit('new', { count: 2, arrives: 3 })]);
    expect(moveSome(some, 'a', 1, { round: 3, announced: false }, key)).toEqual([bandit('a', { count: 2 }), bandit('new', { count: 3, arrives: 3 })]);
    expect(moveSome(some, 'new', 2, null, key)).toEqual([bandit('a', { count: 5 })]);
    expect(moveSome(some, 'new', 2, { round: 4, announced: true }, key)[1]).toEqual(bandit('new', { count: 2, arrives: 4, announced: true }));
    expect(moveSome([bandit('a', { count: 1, xp: 5 }), bandit('b', { count: 1, arrives: 3 })], 'b', 1, null, key)).toHaveLength(2);
  });
});

describe('the start of a fight with reinforcements', () => {
  const both = [bandit('here'), bandit('known', { arrives: 3, announced: true }), bandit('secret', { arrives: 5 }), bram()];

  it('tells players only of those they may know', async () => {
    const events = await launched(payloadOf(both));
    const players = read(events, ['all']);
    expect(namesOf(players.combatants)).toEqual(['Bandit 1', 'Bandit 2', 'Bandit 3', 'Bandit 4', 'Bram']);
    expect(onTheWay(players).map(({ name, arrives, initiative }) => [name, arrives, initiative !== null]).sort()).toEqual([['Bandit 3', 3, true], ['Bandit 4', 3, true]]);
    const dm = read(events);
    expect(dm.reserve.map(({ item }) => [item.arrives, item.initiative !== null, item.hp?.hp])).toEqual([[5, true, 11], [5, true, 11]]);
    expect([...reserveNames(dm).values()]).toEqual(['Bandit 5', 'Bandit 6']);
    expect(tellsOfReserve(events, dm)).toBe(false);
  });

  it('surprises nobody who comes later', async () => {
    const seats = surpriseSeats(both, { nameOf: () => 'Bandit', membersOf: () => [], characterName: () => 'Bram' });
    expect(seats.map((seat) => seat.name)).toEqual(['Bandit 1', 'Bandit 2', 'Bram']);
    const built = await buildLaunch([...both.slice(0, 3), bram({ arrives: 2 })], context);
    expect(built.combatants.some((item) => item.surprised)).toBe(false);
    expect(surpriseSeats([bram({ arrives: 2 }), bram({ key: 'again' })], { nameOf: () => '', membersOf: () => [], characterName: () => 'Bram' })).toEqual([]);
  });

  it('leaves the number away while only a secret one has the same name', async () => {
    const events = await launched(payloadOf([bandit('secret', { count: 1, arrives: 3 }), bandit('here', { count: 1 })]));
    expect(namesOf(read(events, ['all']).combatants)).toEqual(['Bandit']);
  });

  it('keeps secret ones of a known faction and of a hidden one apart from what everyone reads', async () => {
    const factions: PreparedFaction[] = [
      { id: 'known', name: 'Smugglers', tone: 'ruby', symbol: 'skull', side: 'enemies' },
      { id: 'hidden', name: 'The cult', tone: 'river', symbol: 'crown', side: 'enemies', hidden: true },
    ];
    const events = await launched(payloadOf([bandit('a', { faction: 'known' }), bandit('b', { faction: 'known', arrives: 3 }), bandit('c', { faction: 'hidden', arrives: 3, count: 1 }), bram()], { factions }));
    const dm = read(events);
    expect(tellsOfReserve(events, dm)).toBe(false);
    expect(dm.reserve.map(({ item }) => item.faction?.name)).toEqual(['Smugglers', 'Smugglers', 'The cult']);
    const joined = reserveJoins(dm, dm.reserve.map(({ item }) => item.pid));
    expect(JSON.stringify(joined)).not.toContain('cult');
    const players = read([...events, ...joined], ['all']);
    expect(players.combatants.filter((item) => item.hidden)).toHaveLength(1);
    expect(players.combatants.filter((item) => item.faction?.name === 'Smugglers')).toHaveLength(4);
  });

  it('keeps the name of hidden opponents for the DM roles, also when they come', async () => {
    const events = await launched(payloadOf([bandit('secret', { count: 1, arrives: 2 }), bandit('known', { count: 1, arrives: 2, announced: true }), bram()], { hideOpponents: true }));
    const dm = read([...events, { scope: 'all', event: { t: 'init', pid: read(events).combatants.find((item) => item.kind === 'pc')!.pid, value: 10, dice: [10], mod: 0 } }]);
    const joined = reserveJoins(dm, dm.reserve.map(({ item }) => item.pid));
    expect(JSON.stringify([...events, ...joined].filter((entry) => entry.scope === 'all'))).not.toContain('Bandit');
    expect(dm.reserve[0]!.item.name).toBe('Bandit');
    expect(dueReserve(dm)).toEqual([]);
  });
});

describe('someone who is added to the running fight for a later round', () => {
  const join = async (item: PreparedParticipant, before: OutgoingEvent[]) => joiningEvents(await buildLaunch([item], context), item.side, read(before));

  it('joins for everyone, or only for DM roles', async () => {
    const before = await launched(payloadOf([bandit('here', { count: 1 }), bram()]));
    const known = await join(bandit('new', { count: 1, arrives: 4, announced: true }), before);
    expect(onTheWay(read([...before, ...known], ['all']))).toMatchObject([{ name: 'Bandit 2', arrives: 4 }]);
    const secret = await join(bandit('new', { count: 1, arrives: 4 }), before);
    expect(secret.every((entry) => entry.scope === 'gm')).toBe(true);
    const dm = read([...before, ...secret]);
    expect([...reserveNames(dm).values()]).toEqual(['Bandit 2']);
    // The next one who comes at once takes the number everyone expects
    const more = await join(bandit('more', { count: 1 }), [...before, ...secret]);
    expect(namesOf(read([...before, ...secret, ...more], ['all']).combatants)).toEqual(['Bandit', 'Bandit 2', 'Bram']);
  });
});

describe('what a DM role does with someone who comes later', () => {
  const roll = () => ({ value: 7, dice: [7], mod: 0 });
  const setUp = async () => {
    const before = await launched(payloadOf([bandit('here', { count: 1 }), bandit('known', { count: 1, arrives: 4, announced: true }), bandit('secret', { count: 1, arrives: 3 })]));
    const state = read(before);
    const knownPid = onTheWay(state)[0]!.pid;
    const running = [...before, { scope: 'all' as const, event: { t: 'turn' as const, pid: state.combatants.find((item) => !item.away)!.pid, round: 1 } }];
    return { before, running, knownPid, secretPid: state.reserve[0]!.item.pid };
  };

  it('brings them in at once, before the first round too', async () => {
    const { before, running, knownPid, secretPid } = await setUp();
    for (const events of [before, running])
      for (const pid of [knownPid, secretPid]) {
        const now = bringNow(read(events), pid, roll);
        expect(tellsOfReserve(now, read(events))).toBe(false);
        expect(read([...events, ...now], ['all']).combatants.find((item) => item.pid === pid)).toMatchObject({ away: false, there: true, arrives: null });
      }
    expect(bringNow(read(before), read(before).combatants.find((item) => !item.away)!.pid, roll)).toEqual([]);
  });

  it('calls them off: players see nobody then, DM roles still do', async () => {
    const { running, knownPid, secretPid } = await setUp();
    const off = [...running, ...moveArrival(read(running), [knownPid, secretPid], null)];
    expect(read(off).combatants.map((item) => item.pid)).toContain(knownPid);
    expect(namesOf(playerView(read(off)).combatants)).toEqual(['Bandit 1']);
    expect(reservedCombatants(read(off))).toMatchObject([{ arrives: null, name: 'Bandit 3' }]);
    expect(dueArrivals(read(off))).toEqual([]);
  });

  it('is told what is due with the turn before', async () => {
    const { running, secretPid } = await setUp();
    expect(dueArrivals(read(running))).toEqual([]);
    const near = [...running, { scope: 'all' as const, event: { t: 'turn' as const, pid: read(running).turn!, round: 2 } }];
    const due = dueArrivals(read(near));
    expect(due.map(({ event }) => event.t)).toEqual(['join']);
    expect(onTheWay(read([...near, ...due], ['all'])).map((item) => item.pid)).toContain(secretPid);
    expect(dueArrivals(read([...near, ...due]))).toEqual([]);
  });
});
