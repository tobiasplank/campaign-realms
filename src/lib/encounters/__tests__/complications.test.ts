/**
 * What gets in the way of a pursuit (plan
 * documentation/20261221_plan_next_stage/05_pursuits_and_factions.md, section
 * 5 and phase 4, release 2).
 */
import { describe, expect, it } from 'vitest';
import { de } from '../../../i18n/de';
import { en } from '../../../i18n/en';
import { sayTo } from '../../ui/address';
import { chaseLogLines } from '../chaseLog';
import { runEvent } from '../chaseTurn';
import type { Complication, PastEntry } from '../complicationEvents';
import { bystanders, drawEntry, endTurn, entryText, helperOf, helpTargets, hurdlesOf, ideaWayOf, lostFeet, openRound, passedBy, passingStrikes, secretQueue, secretRoll, TABLE_DIE, tableOf } from '../complications';
import { parseDmEvent, parsePublicEvent, SURROUNDINGS, type EncounterEvent, type PublicEvent, type PursuitEvent, type RunEntry } from '../events';
import { fightLog } from '../fightLog';
import { DEFAULT_PURSUIT_RULES as rules, parseRoundRules, roundRules, type RoundRules } from '../pursuitRules';
import { sidesAfter } from '../pursuitSetup';
import { trackEnds } from '../pursuitState';
import { deriveState, type EncounterState } from '../state';
import { trackFigures } from '../trackView';

const DM = 'dm-user';
const PLAYER = 'player-user';
const MIRA = '01a24f67-bae7-77a8-bb61-c224b3b185b8';
const authority = { dmIds: new Set([DM]), owners: new Map([[MIRA, PLAYER]]) };
let seq = 0;
const ev = (event: PublicEvent, authorId = DM): EncounterEvent => ({ seq: ++seq, authorId, scope: 'all', createdAt: '2026-12-24T10:00:00Z', event });
const derive = (events: EncounterEvent[]): EncounterState => deriveState(events, authority);
const position = (events: EncounterEvent[], pid = 'mira') => derive(events).track?.runners.find((runner) => runner.pid === pid)?.position;

const runner = (pid: string, at: number) => ({ pid, at, speed: 30, breath: 5 });
/** Mira flees 20 feet ahead of guard B; order a, b, tam, mira, so her turn ends the round. The peddler stands at the way */
const lastTurn = (change: Partial<PursuitEvent> = {}): EncounterEvent[] => [
  ev({ t: 'start', title: 'Harbor' }),
  ev({
    t: 'join',
    combatants: [
      { pid: 'mira', name: 'Mira', side: 'players', kind: 'pc', characterId: MIRA },
      { pid: 'tam', name: 'Tam', side: 'allies', kind: 'npc' },
      { pid: 'a', name: 'Guard A', side: 'enemies', kind: 'monster' },
      { pid: 'b', name: 'Guard B', side: 'enemies', kind: 'monster' },
      { pid: 'ped', name: 'Peddler', side: 'enemies', kind: 'monster' },
    ],
  }),
  ev({ t: 'inits', rolls: [['a', 18], ['b', 15], ['tam', 10], ['mira', 5]].map(([pid, value]) => ({ pid: String(pid), value: Number(value), dice: [Number(value)], mod: 0 })) }),
  ev({ t: 'pursuit', id: 'h1', quarry: ['mira', 'tam'], pursuers: ['a', 'b'], runners: [runner('mira', 30), runner('tam', 30), runner('a', 0), runner('b', 10), runner('ped', 50)], rules: roundRules(rules), surroundings: 'town', ...change }),
  ev({ t: 'turn', pid: 'a', round: 1 }),
  ev({ t: 'turn', pid: 'mira', round: 1 }),
];
const cart = tableOf('town', rules)[2];
const hedge = tableOf('forest', rules)[1];
/** Round 2 with something in the way, Mira on turn */
const round2 = (entry: Complication = cart) => [...lastTurn(), ev({ t: 'complication', round: 2, die: 3, entry }), ev({ t: 'turn', pid: 'a', round: 2 }), ev({ t: 'turn', pid: 'mira', round: 2 })];
const past = (die: number, change: Partial<PastEntry> = {}): PastEntry => ({ hurdle: 'scene', way: 0, mode: 'normal', dice: [die], mod: 2, ...change });
const run = (entry: Partial<RunEntry>, author = PLAYER) => ev({ t: 'run', round: 2, runs: [{ pid: 'mira', feet: 30, ...entry }] }, author);

describe('events', () => {
  it('parses them strictly', () => {
    const good: PublicEvent[] = [
      { t: 'roundend', round: 2, die: 3 },
      { t: 'complication', round: 2, die: 9 },
      { t: 'complication', round: 2, die: 2, entry: hedge },
      { t: 'complication', round: 2, entry: { text: 'A dog barks.', affects: 'all', ways: [], loss: 0 } },
      { t: 'idea', round: 2, pid: 'mira', text: 'I swing over it.' },
      { t: 'ideaanswer', round: 2, pid: 'mira', way: { save: 'dex', dc: 12 } },
      { t: 'ideaanswer', round: 2, pid: 'mira', free: true },
      { t: 'ideaanswer', round: 2, pid: 'mira' },
      { t: 'obstruct', pid: 'mira' },
      { t: 'run', round: 2, runs: [{ pid: 'mira', feet: 30, past: [past(3, { harm: { formula: '1d4', dice: [2], mod: 0 } })] }] },
    ];
    for (const event of good) expect(parsePublicEvent(JSON.parse(JSON.stringify(event)))).toEqual(event);
    const entry = { text: 'A dog barks.', affects: 'quarry', ways: [{ skill: 'athletics', dc: 12 }], loss: 15 };
    const bad: unknown[] = [
      { t: 'roundend', round: 2, die: 0 },
      { t: 'complication', round: 0 },
      { t: 'complication', round: 2, note: 'secret' },
      ...[{ id: 'town-7', text: undefined }, { id: 'town-1' }, { text: '' }, { text: ' x' }, { affects: 'nobody' }, { loss: -5 }, { damage: '3' }, { damage: 'much' }, { veil: false }, { ways: [{ skill: 'flying', dc: 12 }] }, { ways: [{ skill: 'athletics', save: 'dex', dc: 12 }] }, { ways: Array.from({ length: 4 }, () => ({ save: 'dex', dc: 12 })) }].map((change) => ({ t: 'complication', round: 2, entry: { ...entry, ...change } })),
      { t: 'idea', round: 2, pid: 'mira', text: 'x'.repeat(201) },
      { t: 'ideaanswer', round: 2, pid: 'mira', free: true, way: { save: 'dex', dc: 12 } },
      { t: 'obstruct', pid: 'mira', dc: 30 },
      { t: 'run', round: 2, runs: [{ pid: 'mira', feet: 30, past: [] }] },
      { t: 'run', round: 2, runs: [{ pid: 'mira', feet: 30, past: [past(3), past(4)] }] },
      { t: 'run', round: 2, runs: [{ pid: 'mira', feet: 30, past: [past(21)] }] },
    ];
    for (const event of bad) expect(parsePublicEvent(event), JSON.stringify(event)).toBeNull();
  });

  it('still reads the rules of pursuits from before', () => {
    const { complicationDc: _dc, complicationLoss: _loss, ...rest } = roundRules(rules);
    const old: RoundRules = rest;
    expect(parseRoundRules(old)).toEqual(old);
    expect(parseRoundRules(roundRules(rules))).toEqual(roundRules(rules));
    expect(parseRoundRules({ ...old, complicationLoss: 7 })).toBeNull();
    expect(tableOf('town', old)[0].loss).toBe(15);
  });
});

describe('tables', () => {
  it('has six entries with words in both languages for every kind of place', () => {
    for (const place of SURROUNDINGS) {
      const table = tableOf(place, rules);
      expect(table).toHaveLength(6);
      for (const dictionary of [de, en]) {
        const words = table.map((entry) => entryText(entry, dictionary.complications.entries));
        expect(new Set(words).size).toBe(6);
        expect(words.every((text) => text.length > 10)).toBe(true);
      }
      for (const entry of table) expect(parsePublicEvent({ t: 'complication', round: 1, entry })).not.toBeNull();
    }
    expect(entryText({ text: 'Own words', affects: 'all', ways: [], loss: 0 }, en.complications.entries)).toBe('Own words');
  });

  it('offers Athletics and Acrobatics for each other at a harder DC', () => {
    expect(cart.ways).toEqual([{ skill: 'acrobatics', dc: 12 }, { skill: 'athletics', dc: 14 }]);
    expect(tableOf('town', rules)[5].ways).toEqual([{ save: 'dex', dc: 12 }]);
  });

  it('draws an entry once while others are left', () => {
    const table = tableOf('town', rules);
    expect(drawEntry(table, 7, [])).toBeNull();
    expect(drawEntry(table, 3, [])?.id).toBe('town-3');
    expect(drawEntry(table, 3, ['town-3', 'town-4'])?.id).toBe('town-5');
    expect(drawEntry(table, 6, ['town-6'])?.id).toBe('town-1');
    expect(drawEntry(table, 2, table.map((entry) => entry.id!))?.id).toBe('town-2');
  });
});

describe('the start of a round', () => {
  it('goes on at once when the die says the way is free, also for a player', () => {
    const events = lastTurn();
    const sent = endTurn(derive(events), () => 9);
    expect(sent).toEqual([{ t: 'complication', round: 2, die: 9 }, { t: 'turn', pid: 'a', round: 2, ends: derive(events).turnSeq }]);
    const state = derive([...events, ...sent.map((event) => ev(event, PLAYER))]);
    expect(state).toMatchObject({ round: 2, turn: 'a', track: { complication: { round: 2, die: 9, entry: null }, closing: null } });
  });

  it('asks the DM roles first when something stands in the way', () => {
    const events = lastTurn();
    expect(endTurn(derive(events), () => 3)).toEqual([{ t: 'roundend', round: 1, die: 3 }]);
    const waiting = [...events, ev({ t: 'roundend', round: 1, die: 3 }, PLAYER)];
    expect(derive(waiting).track?.closing).toEqual({ seq, round: 1, tries: [], die: 3 });
    // Neither the turn nor the entry comes from a player
    const forged = derive([...waiting, ev({ t: 'complication', round: 2, die: 9 }, PLAYER), ev({ t: 'turn', pid: 'a', round: 2 }, PLAYER)]);
    expect(forged).toMatchObject({ round: 1, track: { complication: null } });
    const shown = derive([...waiting, ...openRound(derive(waiting), 3, cart).map((event) => ev(event))]);
    expect(shown).toMatchObject({ round: 2, track: { complication: { entry: { id: 'town-3' } }, used: ['town-3'], closing: null } });
  });

  it('leaves the die to a DM role when rolls are hidden, and tells players nothing of it', () => {
    const events = lastTurn();
    // Whoever ends the round doesn't roll, whatever the die would say
    const sent = endTurn(derive(events), () => { throw new Error('rolled'); }, true);
    expect(sent).toEqual([{ t: 'roundend', round: 1, hidden: true }]);
    const waiting = [...events, ev(sent[0], PLAYER)];
    expect(derive(waiting).track?.closing).toEqual({ seq, round: 1, tries: [], hidden: true });
    const gm = (die: number, authorId = DM, round = 1): EncounterEvent => ({ ...ev({ t: 'end' }, authorId), scope: 'gm', event: secretRoll(round, () => die) });
    // Only a DM role's die for this round counts, and only the first one
    expect(derive([...waiting, gm(5, PLAYER), gm(6, DM, 2), gm(3), gm(4)]).track?.closing?.die).toBe(3);
    // A die sent in the open stays as it is
    expect(derive([...events, ev({ t: 'roundend', round: 1, die: 8 }), gm(3)]).track?.closing?.die).toBe(8);
    const rolled = derive([...waiting, gm(3)]);
    for (const next of [endTurn(rolled), openRound(rolled, undefined, cart)]) expect(JSON.stringify(next)).not.toContain('"die"');
    expect(derive([...waiting, gm(3), ...endTurn(rolled).map((event) => ev(event))])).toMatchObject({ round: 2, turn: 'a', track: { closing: null } });
    expect(derive([...waiting, ...openRound(derive(waiting), undefined, cart).map((event) => ev(event))]).track?.complication).toMatchObject({ round: 2, die: null, entry: { id: 'town-3' } });
  });

  it('rolls nothing in secret without a table, and reads only one of die and hidden', () => {
    const state = derive(lastTurn({ surroundings: undefined }));
    expect(endTurn(state, () => 3, true)).toEqual([{ t: 'turn', pid: 'a', round: 2, ends: state.turnSeq }]);
    expect(derive([...lastTurn({ surroundings: undefined }), ev({ t: 'roundend', round: 1, hidden: true })]).track?.closing).toBeNull();
    for (const wrong of [{ hidden: false }, { hidden: true, die: 3 }, { hidden: 1 }]) expect(parsePublicEvent({ t: 'roundend', round: 1, ...wrong })).toBeNull();
    expect(parsePublicEvent(secretRoll(1, () => 3))).toBeNull();
    for (const wrong of [{ die: 3 }, { die: '3' }, { die: '000' }, { die: '101' }, { die: '0003' }, { round: 0 }, { pid: 'a' }]) expect(parseDmEvent({ t: 'tabledie', round: 1, die: '003', ...wrong })).toBeNull();
  });

  it('seals every secret die at the same length', () => {
    const dice = Array.from({ length: TABLE_DIE }, (_, index) => secretRoll(4, () => index + 1));
    expect(dice.map((event) => parseDmEvent(event))).toEqual(dice);
    expect(new Set(dice.map((event) => JSON.stringify(event).length)).size).toBe(1);
  });

  it('rolls in secret once for a closing step, and repeats a failed roll after pauses that end', () => {
    const queue = secretQueue();
    const first = { seq: 7, round: 2, tries: [], hidden: true as const };
    expect(queue.take({ seq: 6, round: 2, tries: [], die: 4 })).toBe(false);
    expect(queue.take({ ...first, die: 4 })).toBe(false);
    expect(queue.take(first)).toBe(true);
    const waits: (number | null)[] = [];
    for (;;) {
      // Nothing goes out while a roll is on its way or its pause runs
      expect(queue.take(first)).toBe(false);
      const wait = queue.settle(first.seq, false);
      waits.push(wait);
      expect(queue.take(first)).toBe(false);
      if (wait === null) break;
      queue.release(first.seq);
      expect(queue.take(first)).toBe(true);
    }
    expect(waits).toEqual([3000, 6000, 12000, null]);
    // A second pursuit ends the same round: it gets a die and pauses of its own
    const second = { ...first, seq: 12 };
    expect(queue.take(second)).toBe(true);
    queue.release(first.seq);
    expect(queue.settle(first.seq, false)).toBeNull();
    expect(queue.take(second)).toBe(false);
    expect(queue.settle(second.seq, false)).toBe(3000);
  });

  it('takes nothing from players but a free way, and nothing for a round that runs', () => {
    const events = lastTurn();
    expect(derive([...events, ev({ t: 'complication', round: 2, die: 3, entry: cart }, PLAYER)]).track?.complication).toBeNull();
    expect(derive([...events, ev({ t: 'complication', round: 2, die: 3 }, PLAYER)]).track?.complication).toBeNull();
    expect(derive([...events, ev({ t: 'complication', round: 1, entry: cart })]).track?.complication).toBeNull();
    expect(derive([...round2(), ev({ t: 'complication', round: 2, entry: hedge })]).track?.complication?.entry?.id).toBe('town-3');
  });

  it('lets a DM role choose again before the round begins', () => {
    const state = derive([...lastTurn(), ev({ t: 'complication', round: 2, entry: cart }), ev({ t: 'complication', round: 2, entry: hedge })]);
    expect(state.track).toMatchObject({ used: ['forest-2'], complication: { entry: { id: 'forest-2' } } });
    expect(state.chaseMarks.filter((mark) => mark.kind === 'complication')).toHaveLength(1);
  });

  it('stays as it was without a table', () => {
    const state = derive(lastTurn({ surroundings: undefined }));
    expect(endTurn(state, () => 3)).toEqual([{ t: 'turn', pid: 'a', round: 2, ends: state.turnSeq }]);
  });
});

describe('getting past', () => {
  it('costs at most half of the way, in steps of 5 feet', () => {
    expect([lostFeet(30, 15), lostFeet(25, 15), lostFeet(60, 15), lostFeet(60, 60), lostFeet(0, 15)]).toEqual([15, 10, 15, 30, 0]);
  });

  it('counts a run only with its roll, and loses way on a failure', () => {
    const events = round2();
    expect(hurdlesOf(derive(events), 'mira')).toMatchObject([{ hurdle: 'scene', loss: 15 }]);
    expect(hurdlesOf(derive(events), 'a')).toEqual([]);
    expect(position([...events, run({})])).toBe(30);
    expect(position([...events, run({ past: [past(10)] })])).toBe(60);
    expect(position([...events, run({ past: [past(9)] })])).toBe(45);
    // The second way is harder; a way that isn't offered changes nothing
    expect(position([...events, run({ past: [past(10, { way: 1 })] })])).toBe(45);
    expect(position([...events, run({ past: [past(19, { way: 2 })] })])).toBe(30);
    // Whoever stays needs no roll
    expect(position([...events, run({ feet: 0 })])).toBe(30);
    expect(position([...events, run({ feet: 0, past: [past(19)] })])).toBe(30);
  });

  it('rolls damage exactly on a failure and books it on characters', () => {
    const events = round2(hedge);
    const harm = { formula: '1d4', dice: [3], mod: 0 };
    expect(position([...events, run({ past: [past(2)] })])).toBe(30);
    expect(position([...events, run({ past: [past(19, { harm })] })])).toBe(30);
    expect(position([...events, run({ past: [past(2, { harm: { ...harm, formula: '1d6' } })] })])).toBe(30);
    const state = derive([...events, run({ past: [past(2, { harm })] })]);
    expect(state.pcEffects).toMatchObject([{ pid: 'mira', change: 'damage', amount: 3 }]);
    expect(state.track?.runs.at(-1)).toMatchObject({ from: 30, feet: 15, lost: 15, past: [{ success: false, harm: 3 }] });
  });

  it('builds the run with its rolls, damage included', () => {
    const events = round2(hedge);
    const event = runEvent(derive(events), ['mira'], { sprint: null, push: false, aim: null, past: [{ hurdle: 'scene', way: 1, mode: 'normal' }] }, () => null, () => 2, (_, way) => ('skill' in way && way.skill === 'acrobatics' ? 5 : 0));
    expect(event.runs[0].past).toEqual([{ hurdle: 'scene', way: 1, mode: 'normal', dice: [2], mod: 5, harm: { formula: '1d4', dice: [2], mod: 0 } }]);
    expect(parsePublicEvent(event)).toEqual(event);
    expect(position([...events, ev(event, PLAYER)])).toBe(45);
  });

  it('books the damage of a creature with its run: once, and without hit points for players', () => {
    const stats: EncounterEvent = { seq: ++seq, authorId: DM, scope: 'gm', createdAt: '2026-12-24T10:00:00Z', event: { t: 'stats', entries: [{ pid: 'tam', ac: 12, hpMax: 20, initMod: 0 }] } };
    const events = [...lastTurn(), stats, ev({ t: 'complication', round: 2, die: 3, entry: hedge }), ev({ t: 'turn', pid: 'tam', round: 2 })].map((event) => ({ ...event, seq: ++seq }));
    const tamRuns = () => ev({ t: 'run', round: 2, runs: [{ pid: 'tam', feet: 30, past: [past(2, { harm: { formula: '1d4', dice: [3], mod: 0 } })] }] });
    const hpOf = (state: EncounterState) => state.combatants.find((item) => item.pid === 'tam')?.hp;
    const once = derive([...events, tamRuns()]);
    expect(hpOf(once)).toMatchObject({ hp: 17, hpMax: 20 });
    expect(once.npcEffects).toMatchObject([{ pid: 'tam', change: 'damage', amount: 3 }]);
    // Two windows of DM roles: the second run doesn't count, so neither does its damage
    const twice = derive([...events, tamRuns(), tamRuns()]);
    expect(hpOf(twice)).toMatchObject({ hp: 17 });
    expect(twice.npcEffects).toHaveLength(1);
    // Players receive no `gm` events
    const seen = derive([...events, tamRuns()].filter((event) => event.scope === 'all'));
    expect(hpOf(seen)).toBeNull();
    expect(seen.npcEffects).toEqual([]);
    expect(seen.track?.runs.at(-1)?.past).toMatchObject([{ harm: 3 }]);
  });

  it('takes an own idea once a DM role has said how', () => {
    const asked = [...round2(), ev({ t: 'idea', round: 2, pid: 'mira', text: 'I swing over it.' }, PLAYER)];
    expect(derive(asked).track?.complication?.ideas).toMatchObject([{ pid: 'mira', answer: null }]);
    expect(derive([...round2(), ev({ t: 'idea', round: 2, pid: 'tam', text: 'Not mine' }, PLAYER)]).track?.complication?.ideas).toEqual([]);
    expect(derive([...asked, ev({ t: 'ideaanswer', round: 2, pid: 'mira', free: true }, PLAYER)]).track?.complication?.ideas[0].answer).toBeNull();
    expect(position([...asked, ev({ t: 'ideaanswer', round: 2, pid: 'mira', way: { skill: 'athletics', dc: 8 } }), run({ past: [past(6, { way: 2 })] })])).toBe(60);
    const [open] = hurdlesOf(derive([...asked, ev({ t: 'ideaanswer', round: 2, pid: 'mira', way: { save: 'dex', dc: 8 } })]), 'mira');
    expect(open.ways[ideaWayOf(open) ?? 0]).toEqual({ save: 'dex', dc: 8 });
    expect(hurdlesOf(derive(asked), 'mira').map(ideaWayOf)).toEqual([null]);
    expect(position([...asked, ev({ t: 'ideaanswer', round: 2, pid: 'mira', free: true }), run({})])).toBe(60);
    const refused = [...asked, ev({ t: 'ideaanswer', round: 2, pid: 'mira' })];
    expect(position([...refused, run({})])).toBe(30);
    expect(derive([...refused, ev({ t: 'idea', round: 2, pid: 'mira', text: 'Another way' }, PLAYER)]).track?.complication?.ideas).toMatchObject([{ text: 'Another way', answer: null }]);
  });

  it('puts what a quarry throws in the way of those behind it, once', () => {
    const events = [...round2(), ev({ t: 'obstruct', pid: 'mira' }, PLAYER), ev({ t: 'turn', pid: 'a', round: 3 })];
    const state = derive(events);
    expect(hurdlesOf(state, 'a')).toMatchObject([{ hurdle: 'thrown', loss: 15 }]);
    expect(hurdlesOf(state, 'tam')).toEqual([]);
    const ran = [...events, ev({ t: 'run', round: 3, runs: [{ pid: 'a', feet: 20, past: [past(5, { hurdle: 'thrown' })] }] })];
    expect(position(ran, 'a')).toBe(10);
    expect(hurdlesOf(derive([...ran, ev({ t: 'turn', pid: 'a', round: 4 })]), 'a')).toEqual([]);
    // It is the action of the turn
    expect(derive([...events, ev({ t: 'obstruct', pid: 'mira' }, PLAYER)]).track?.thrown).toHaveLength(1);
    expect(derive(round2().concat(ev({ t: 'obstruct', pid: 'mira' }, PLAYER), ev({ t: 'obstruct', pid: 'mira' }, PLAYER))).track?.thrown).toHaveLength(1);
  });

  it('knows who helps, whom one may help, and forgets it after the run', () => {
    const events = round2();
    expect(helpTargets(derive(events), 'tam')).toEqual(['mira']);
    expect(helpTargets(derive(events), 'b')).toEqual([]);
    const helped = [...events, ev({ t: 'act', pid: 'tam', action: 'help', target: 'mira' })];
    expect(helperOf(derive(helped), 'mira')).toBe('tam');
    expect(helperOf(derive([...helped, run({ past: [past(10)] })]), 'mira')).toBeNull();
  });
});

describe('creatures at the side of the way', () => {
  it('asks when a run passes them, and leaves them out of the end', () => {
    const events = round2();
    expect(bystanders(derive(events)).map((entry) => entry.pid)).toEqual(['ped']);
    expect(passedBy(derive([...events, run({ past: [past(9)] })]))).toEqual([]);
    const passed = derive([...events, run({ past: [past(10)] })]);
    expect(passedBy(passed)).toMatchObject([{ by: 'ped', runner: 'mira' }]);
    expect(trackEnds(passed).map((entry) => entry.pid)).not.toContain('ped');
  });

  it('keeps asking until the turn after is over, but not once it attacked or for its own side', () => {
    const passed = [...round2(), run({ past: [past(10)] })];
    const next = [...passed, ev({ t: 'turn', pid: 'a', round: 3 })];
    expect(passedBy(derive(next))).toHaveLength(1);
    expect(passedBy(derive([...next, ev({ t: 'turn', pid: 'b', round: 3 })]))).toEqual([]);
    const strike = ev({ t: 'attack', pid: 'ped', target: 'mira', name: 'Club', mode: 'normal', dice: [12], mod: 2, damage: null, cost: 'reaction', later: '1d4' });
    const struck = [...passed, strike];
    expect(passingStrikes(derive(struck))).toMatchObject([{ pid: 'ped', target: 'mira' }]);
    expect(passedBy(derive(struck))).toEqual([]);
    // Its own turn brings the Reaction back, not the question
    expect(passedBy(derive([...struck, ev({ t: 'turn', pid: 'ped', round: 3 })]))).toEqual([]);
    const friendly = lastTurn({ quarry: ['a'], pursuers: ['mira', 'tam'], runners: [runner('a', 30), runner('b', 0), runner('mira', 0), runner('tam', 0), runner('ped', 50)] });
    const fled = [...friendly, ev({ t: 'turn', pid: 'a', round: 2 }), ev({ t: 'run', round: 2, runs: [{ pid: 'a', feet: 30 }] })];
    expect(position(fled, 'a')).toBe(60);
    expect(passedBy(derive(fled))).toEqual([]);
  });

  it('attacks once for a run, whoever answers first', () => {
    const passed = [...round2(), run({ past: [past(10)] })];
    const [passing] = passedBy(derive(passed));
    const strike = (change: Partial<{ run: number; target: string }> = {}) => ev({ t: 'attack', pid: 'ped', target: 'mira', name: 'Club', mode: 'normal', dice: [12], mod: 2, damage: null, cost: 'reaction', later: '1d4', run: passing.seq, ...change });
    const strikes = (events: EncounterEvent[]) => derive([...passed, ...events]).attacks.length;
    expect(strikes([strike()])).toBe(1);
    expect(strikes([strike(), strike()])).toBe(1);
    // Also when its own turn brought the Reaction back in between
    expect(strikes([strike(), ev({ t: 'turn', pid: 'ped', round: 3 }), strike()])).toBe(1);
    expect(strikes([strike({ run: passing.seq - 1 })])).toBe(0);
    expect(strikes([strike({ target: 'tam' })])).toBe(0);
    const { event } = strike();
    expect(parsePublicEvent(event)).toEqual(event);
    expect(parsePublicEvent({ ...event, run: 0 })).toBeNull();
    expect(parsePublicEvent({ ...event, run: 'x' })).toBeNull();
  });

  it('stands on the track without a part until it takes one up', () => {
    const state = derive(round2());
    expect(trackFigures(state).filter((figure) => figure.role === null)).toMatchObject([{ members: [{ pid: 'ped' }], behind: null, front: false }]);
    expect(sidesAfter(state, new Map(), new Map([['ped', { role: null }]]))).toEqual({ quarry: ['mira', 'tam'], pursuers: ['a', 'b'] });
    expect(sidesAfter(state, new Map(), new Map([['ped', { role: 'pursuer' }]]))).toEqual({ quarry: ['mira', 'tam'], pursuers: ['a', 'b', 'ped'] });
  });
});

describe('the log', () => {
  it('says what stood in the way and how the run got past', () => {
    const state = derive([...round2(hedge), run({ past: [past(2, { harm: { formula: '1d4', dice: [3], mod: 0 } })] })]);
    const lines = state.chaseMarks.flatMap((chase) => chaseLogLines({ chase }, { t: en.chase.log, abilities: en.rules.abilities, skills: en.rules.skills, lang: 'en', say: sayTo(null, (pid) => pid, 'en'), entryText: (entry) => entryText(entry, en.complications.entries) }));
    expect(lines).toContain('In the way: A hedge of thorns closes off the path.');
    expect(lines).toContain('Athletics 4 against DC 12, held up.');
    expect(lines).toContain('3 damage.');
    expect(lines).toContain('15 ft. lost.');
  });

  it('stands at the beginning of its round, and says nothing about a free way', () => {
    const state = derive(round2(hedge));
    const mark = state.chaseMarks.find((entry) => entry.kind === 'complication');
    const group = fightLog(state, 'all', { mine: () => true }, 50).find((turn) => turn.actions.some((action) => action.chase === mark));
    expect(group).toMatchObject({ round: 2, pid: 'a' });
    expect(derive([...lastTurn(), ev({ t: 'complication', round: 2, die: 9 }), ev({ t: 'turn', pid: 'a', round: 2 })]).chaseMarks.some((entry) => entry.kind === 'complication')).toBe(false);
  });
});
