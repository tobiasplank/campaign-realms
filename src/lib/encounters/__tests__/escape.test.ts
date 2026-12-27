/**
 * The closing step of a pursuit's round (plan
 * documentation/20261221_plan_next_stage/05_pursuits_and_factions.md, phase 5).
 */
import { describe, expect, it } from 'vitest';
import { playerView } from '../conceal';
import { endTurn } from '../complications';
import { de } from '../../../i18n/de';
import { sayTo } from '../../ui/address';
import { chaseLogLines } from '../chaseLog';
import { compareQueue, slipDeviates, slipMod, slipResult, slipRolls, slipSettles, suggestSight, watchersOf, type BodyOf } from '../escape';
import { parsePublicEvent, type DmEvent, type EncounterEvent, type PublicEvent, type PursuitEvent, type SlipEntry } from '../events';
import { logActions } from '../fightLog';
import { fightPill } from '../pill';
import type { ChaseValues } from '../pursuit';
import { DEFAULT_PURSUIT_RULES as rules, roundRules } from '../pursuitRules';
import { caughtCharacters, escapeCandidates, huntersOf, quarryFate, trackDecided, trackEnds } from '../pursuitState';
import { parseEncounterReport } from '../report';
import { buildReport, reportState } from '../reportState';
import { deriveState, type EncounterState } from '../state';
import { captorsOf, summarize, summaryPainting } from '../summary';

const DM = 'dm-user';
const PLAYER = 'player-user';
const MIRA = '01a24f67-bae7-77a8-bb61-c224b3b185b8';
const authority = { dmIds: new Set([DM]), owners: new Map([[MIRA, PLAYER]]) };
let seq = 0;
const ev = (event: PublicEvent | DmEvent, authorId = DM): EncounterEvent => ({ seq: ++seq, authorId, scope: 'all', createdAt: '2026-12-24T10:00:00Z', event });
const derive = (events: EncounterEvent[]): EncounterState => deriveState(events, authority);

const runner = (pid: string, at: number, extra = {}) => ({ pid, at, speed: 30, breath: 2, ...extra });
const pursuit = (change: Partial<PursuitEvent> = {}): PursuitEvent => ({ t: 'pursuit', id: 'h1', quarry: ['mira', 'tam'], pursuers: ['a', 'b'], runners: [runner('mira', 60), runner('tam', 20), runner('a', 0), runner('b', 10)], rules: roundRules(rules), ...change });
/** Mira is 50 feet ahead of guard B, her companion only 10; the last turn of round 2 */
const lastTurn = (start: PursuitEvent = pursuit()): EncounterEvent[] => [
  ev({ t: 'start', title: 'Harbor' }),
  ev({
    t: 'join',
    combatants: [
      { pid: 'mira', name: 'Mira', side: 'players', kind: 'pc', characterId: MIRA },
      { pid: 'tam', name: 'Tam', side: 'allies', kind: 'npc' },
      { pid: 'a', name: 'Guard A', side: 'enemies', kind: 'monster' },
      { pid: 'b', name: 'Guard B', side: 'enemies', kind: 'monster' },
    ],
  }),
  ev({ t: 'inits', rolls: [{ pid: 'a', value: 18, dice: [18], mod: 0 }, { pid: 'b', value: 15, dice: [15], mod: 0 }, { pid: 'tam', value: 10, dice: [10], mod: 0 }, { pid: 'mira', value: 5, dice: [5], mod: 0 }] }),
  ev(start),
  ev({ t: 'turn', pid: 'a', round: 1 }),
  ev({ t: 'turn', pid: 'mira', round: 2 }),
];
const roundend = (author = DM, round = 2) => ev({ t: 'roundend', round }, author);
const sight = (pid = 'mira', author = DM, round = 2) => ev({ t: 'sight', round, quarry: [{ pid, mode: 'normal' }] }, author);
const roll = (die: number, change: Partial<SlipEntry> = {}): SlipEntry => ({ pid: 'mira', mode: 'normal', dice: [die], mod: 3, ...change });
/** Event number of the last roll */
let rolledAt = 1;
const slip = (entry: SlipEntry | SlipEntry[], author = PLAYER, round = 2) => {
  const event = ev({ t: 'slip', round, rolls: [entry].flat() }, author);
  rolledAt = event.seq;
  return event;
};
const slipped = (escaped: boolean, author = DM, pid = 'mira', rolled = rolledAt) => ev({ t: 'slipped', round: 2, results: [{ pid, roll: rolled, escaped }] }, author);
const outcome = (events: EncounterEvent[], pid = 'mira') => derive(events).track?.closing?.tries.find((entry) => entry.pid === pid)?.outcome;

const values = (change: Partial<ChaseValues>): ChaseValues => ({ run: 0, stealth: 0, perception: 10, speed: 30, conSave: 0, ...change });
const bodies: Record<string, ChaseValues> = { mira: values({ stealth: 5 }), a: values({ perception: 12 }), b: values({ perception: 14 }) };
const bodyOf: BodyOf = (item) => bodies[item.pid];

describe('events of the closing step', () => {
  it('parses them strictly', () => {
    const good: PublicEvent[] = [
      { t: 'roundend', round: 2 },
      { t: 'sight', round: 2, quarry: [{ pid: 'mira', mode: 'advantage', reason: 'fog' }, { pid: 'tam', mode: 'normal' }] },
      { t: 'slip', round: 2, rolls: [{ pid: 'mira', mode: 'disadvantage', dice: [4, 17], mod: 7 }] },
      { t: 'slipped', round: 2, results: [{ pid: 'mira', roll: 7, escaped: true }] },
    ];
    for (const event of good) expect(parsePublicEvent(JSON.parse(JSON.stringify(event)))).toEqual(event);
    const bad: unknown[] = [
      { t: 'roundend' },
      { t: 'roundend', round: 0 },
      { t: 'roundend', round: 2, pid: 'mira' },
      { t: 'sight', round: 2, quarry: [] },
      { t: 'sight', round: 2, quarry: [{ pid: 'mira', mode: 'normal' }, { pid: 'mira', mode: 'normal' }] },
      // A reason belongs to its mode; passive Perception never stands in an event
      { t: 'sight', round: 2, quarry: [{ pid: 'mira', mode: 'normal', reason: 'fog' }] },
      { t: 'sight', round: 2, quarry: [{ pid: 'mira', mode: 'disadvantage', reason: 'fog' }] },
      { t: 'sight', round: 2, quarry: [{ pid: 'mira', mode: 'normal', perception: 14 }] },
      { t: 'slip', round: 2, rolls: [{ pid: 'mira', mode: 'normal', dice: [21], mod: 0 }] },
      { t: 'slip', round: 2, rolls: [{ pid: 'mira', mode: 'advantage', dice: [2], mod: 0 }] },
      { t: 'slip', round: 2, rolls: [{ pid: 'mira', mode: 'normal', dice: [2], mod: 0, total: 30 }] },
      { t: 'slipped', round: 2, results: [{ pid: 'mira', roll: 7, escaped: 1 }] },
      { t: 'slipped', round: 2, results: [{ pid: 'mira', escaped: true }] },
      { t: 'slipped', round: 2, results: [{ pid: 'mira', roll: 7, escaped: true, against: 14 }] },
    ];
    for (const event of bad) expect(parsePublicEvent(event)).toBeNull();
  });
});

describe('end of a round', () => {
  it('comes before the next round only when someone may escape', () => {
    const state = derive(lastTurn());
    expect(escapeCandidates(state)).toEqual(['mira']);
    expect(endTurn(state)).toEqual([{ t: 'roundend', round: 2 }]);
    const closing = derive([...lastTurn(), roundend(PLAYER)]);
    expect(closing.track?.closing).toEqual({ seq, round: 2, tries: [] });
    expect(endTurn(closing)).toEqual([{ t: 'turn', pid: 'a', round: 3, ends: closing.turnSeq }]);
    // Round 1, too close, or held
    const early = derive([...lastTurn().slice(0, -1), ev({ t: 'turn', pid: 'mira', round: 1 })]);
    expect(endTurn(early)).toEqual([{ t: 'turn', pid: 'a', round: 2, ends: early.turnSeq }]);
    const near = derive(lastTurn(pursuit({ runners: [runner('mira', 35), runner('tam', 20), runner('a', 0), runner('b', 10)] })));
    expect(endTurn(near)).toEqual([{ t: 'turn', pid: 'a', round: 3, ends: near.turnSeq }]);
    const held = derive([...lastTurn(pursuit({ runners: [runner('mira', 60), runner('tam', 20), runner('a', 0), runner('b', 10)] })), ev({ t: 'cond', pid: 'mira', condition: 'grappled', on: true })]);
    expect(escapeCandidates({ ...held, holds: [{ target: 'mira', by: 'a' } as never] })).toEqual([]);
  });

  it('opens and closes only for those who may', () => {
    const start = lastTurn();
    expect(derive([...start, roundend('intruder')]).track?.closing).toBeNull();
    expect(derive([...start, roundend(DM, 3)]).track?.closing).toBeNull();
    // In the middle of a round
    expect(derive([...start.slice(0, -1), ev({ t: 'turn', pid: 'tam', round: 2 }), roundend()]).track?.closing).toBeNull();
    // Nobody runs meanwhile, and players don't skip the step
    const closing = [...start, roundend(PLAYER)];
    expect(derive([...closing, ev({ t: 'run', round: 2, runs: [{ pid: 'mira', feet: 30 }] }, PLAYER)]).track?.runners[0].position).toBe(60);
    expect(derive([...closing, ev({ t: 'turn', pid: 'a', round: 3 }, PLAYER)]).round).toBe(2);
    const next = derive([...closing, ev({ t: 'turn', pid: 'a', round: 3 })]);
    expect(next).toMatchObject({ round: 3, turn: 'a', track: { closing: null } });
  });

  it('lets a quarry escape after its roll and the comparison', () => {
    const asked = [...lastTurn(), roundend(PLAYER), sight()];
    expect(outcome(asked)).toBe('open');
    const rolled = [...asked, slip(roll(14))];
    expect(derive(rolled).track?.closing?.tries[0]).toMatchObject({ outcome: 'rolled', slip: { natural: 14, total: 17 } });
    const away = derive([...rolled, slipped(true)]);
    expect(away.track?.runners[0]).toMatchObject({ fate: 'escaped', out: 2 });
    expect(away.track?.closing?.tries[0].outcome).toBe('escaped');
    const seen = derive([...rolled, slipped(false)]);
    expect(seen.track?.runners[0]).toMatchObject({ fate: null, out: null });
    expect(seen.chaseMarks.slice(-2)).toMatchObject([{ kind: 'slip', total: 17 }, { kind: 'seen', pid: 'mira' }]);
  });

  it('ignores forged and untimely events', () => {
    const asked = [...lastTurn(), roundend(), sight()];
    expect(outcome([...lastTurn(), sight()])).toBeUndefined();
    expect(outcome([...lastTurn(), roundend(), sight('mira', PLAYER)])).toBeUndefined();
    // Too close to its pursuer
    expect(outcome([...lastTurn(), roundend(), sight('tam')], 'tam')).toBeUndefined();
    expect(outcome([...asked, slip(roll(20), 'intruder')])).toBe('open');
    expect(outcome([...asked, slip([roll(20), roll(20, { pid: 'tam' })])])).toBe('open');
    expect(outcome([...asked, slip(roll(20), PLAYER, 3)])).toBe('open');
    // Not before the roll, and never by the player
    expect(outcome([...asked, slipped(true)])).toBe('open');
    expect(outcome([...asked, slip(roll(20)), slipped(true, PLAYER)])).toBe('rolled');
    // One roll counts, one comparison counts
    const first = slip(roll(2));
    const twice = derive([...asked, first, slip(roll(20)), slipped(false, DM, 'mira', first.seq), slipped(true, DM, 'mira', first.seq)]);
    expect(twice.track?.closing?.tries[0]).toMatchObject({ outcome: 'seen', slip: { total: 5 } });
  });

  it('asks again, also after an escape', () => {
    const away = [...lastTurn(), roundend(), sight(), slip(roll(20)), slipped(true)];
    const again = derive([...away, sight()]);
    expect(again.track?.runners[0]).toMatchObject({ fate: null, out: null });
    expect(again.track?.closing?.tries).toMatchObject([{ pid: 'mira', outcome: 'open', slip: null }]);
    expect(outcome([...away, sight('mira', PLAYER)])).toBe('escaped');
  });

  it('counts a comparison only for the roll it names', () => {
    const first = slip(roll(20));
    // One DM role asks again and the player rolls anew; the other's comparison of the first roll arrives late
    const again = [...lastTurn(), roundend(), sight(), first, sight(), slip(roll(2))];
    const late = slipped(true, DM, 'mira', first.seq);
    expect(outcome([...again, late])).toBe('rolled');
    expect(outcome([...again, late, slipped(false)])).toBe('seen');
  });

  it('marks the pill of whoever may roll', () => {
    const asked = derive([...lastTurn(), roundend(), sight()]);
    expect(fightPill(asked, authority, PLAYER)).toMatchObject({ closing: true, ownEscape: true, ownTurn: false, ownNext: false });
    expect(fightPill(asked, authority, 'other')).toMatchObject({ closing: true, ownEscape: false });
  });
});

describe('Stealth against passive Perception', () => {
  it('has to beat the sharpest pursuer', () => {
    const asked = [...lastTurn(), roundend(), sight()];
    const tryAfter = (die: number, change: Partial<SlipEntry> = {}) => {
      const state = derive([...asked, slip(roll(die, change))]);
      return { state, entry: state.track!.closing!.tries[0] };
    };
    const { state, entry } = tryAfter(11);
    expect(watchersOf(state, 'mira', bodyOf).map((watcher) => [watcher.item.pid, watcher.perception, watcher.feet])).toEqual([['b', 14, 50], ['a', 12, 60]]);
    // A tie is seen
    expect(slipResult(state, entry, bodyOf)).toBe(false);
    const better = tryAfter(12);
    expect(slipResult(better.state, better.entry, bodyOf)).toBe(true);
    expect(slipSettles(better.state, better.entry, bodyOf)).toBe(true);
    const other = tryAfter(12, { mode: 'advantage', dice: [12, 3] });
    expect(slipDeviates(other.entry)).toBe(true);
    expect(slipSettles(other.state, other.entry, bodyOf)).toBe(false);
    // Unknown values are left to a DM role
    expect(slipSettles(better.state, better.entry, () => undefined)).toBe(false);
  });

  it('compares each roll once, and again after sending failed', () => {
    const state = derive([...lastTurn(), roundend(), sight(), slip(roll(12))]);
    const queue = compareQueue();
    const due = queue.take(state, bodyOf);
    expect(due).toMatchObject([{ pid: 'mira', escaped: true }]);
    // On its way
    expect(queue.take(state, bodyOf)).toEqual([]);
    // The connection was lost: after a pause it is due again, longer each time and not without end
    const waits = [queue.settle(false)];
    queue.release(due);
    expect(queue.take(state, bodyOf)).toEqual(due);
    waits.push(queue.settle(false), queue.settle(false), queue.settle(false));
    expect(waits).toEqual([3000, 6000, 12000, null]);
    expect(queue.settle(true)).toBeNull();
    expect(queue.settle(false)).toBe(3000);
    // A roll in another mode than suggested is the DM's to decide
    const other = derive([...lastTurn(), roundend(), sight(), slip(roll(12, { mode: 'advantage', dice: [12, 3] }))]);
    expect(compareQueue().take(other, bodyOf)).toEqual([]);
  });

  it('counts Exhaustion, conditions and whoever still runs', () => {
    const tired = pursuit({ runners: [runner('mira', 60, { exhaustion: 1 }), runner('tam', 20), runner('a', 0, { exhaustion: 2 }), runner('b', 10)] });
    const state = derive([...lastTurn(tired), ev({ t: 'cond', pid: 'b', condition: 'poisoned', on: true })]);
    expect(watchersOf(state, 'mira', bodyOf).map((watcher) => watcher.perception)).toEqual([9, 8]);
    expect(slipMod(state, state.combatants.find((item) => item.pid === 'mira')!, bodyOf)).toBe(3);
    const down = derive([...lastTurn(), ev({ t: 'health', pid: 'b', state: 'defeated' })]);
    expect(watchersOf(down, 'mira', bodyOf).map((watcher) => watcher.item.pid)).toEqual(['a']);
  });

  it('suggests a mode from the conditions and rolls once for a group', () => {
    expect(suggestSight([{ conditions: ['invisible'] }])).toEqual({ mode: 'advantage', reason: 'invisible' });
    expect(suggestSight([{ conditions: ['poisoned'] }])).toEqual({ mode: 'disadvantage', reason: 'poisoned' });
    expect(suggestSight([{ conditions: ['invisible', 'poisoned'] }])).toEqual({ mode: 'normal' });
    // One roll for all: any poisoned member counts, but a single unseen one hides nobody
    expect(suggestSight([{ conditions: [] }, { conditions: ['poisoned'] }])).toEqual({ mode: 'disadvantage', reason: 'poisoned' });
    expect(suggestSight([{ conditions: ['invisible'] }, { conditions: [] }])).toEqual({ mode: 'normal' });
    const [one, two] = slipRolls([{ pid: 'a', mod: 1 }, { pid: 'b', mod: 1 }], 'advantage', () => 0.5);
    expect(one.dice).toHaveLength(2);
    expect(two.dice).toEqual(one.dice);
  });
});

describe('end of a pursuit', () => {
  const allGone = () => [...lastTurn(), roundend(), sight(), slip(roll(20)), slipped(true), ev({ t: 'place', places: [{ pid: 'tam', fate: 'caught' }] })];

  it('is decided when nobody flees or nobody hunts', () => {
    expect(trackDecided(derive(lastTurn()))).toBeNull();
    expect(trackDecided(derive(allGone()))).toBe('quarry');
    const alone = derive([...lastTurn(), ev({ t: 'giveup', pid: 'a', on: true, run: true }), ev({ t: 'giveup', pid: 'b', on: true, run: true })]);
    expect(trackDecided(alone)).toBe('pursuers');
    expect(quarryFate(alone, 'mira')).toBe('escaped');
    expect(trackEnds(alone).map((end) => [end.pid, end.fate])).toEqual([['mira', 'escaped'], ['tam', 'escaped'], ['a', 'stopped'], ['b', 'stopped']]);
  });

  it('counts only the hunters of the caught, not those of another pursuit', () => {
    // Guard A alone hunts Mira, guard B alone hunts Tam
    const two = [...lastTurn(pursuit({ quarry: ['mira'], pursuers: ['a'] })).slice(0, 4), ev(pursuit({ id: 'h2', quarry: ['tam'], pursuers: ['b'] })), ev({ t: 'turn', pid: 'a', round: 1 }), ev({ t: 'place', places: [{ pid: 'mira', fate: 'caught' }] })];
    const running = derive(two);
    expect(running.track?.pursuits).toHaveLength(2);
    expect(huntersOf(running.track!, 'mira')).toEqual(['a']);
    const over = derive([...two, ev({ t: 'chaseoff' }), ev({ t: 'end' })]);
    expect(captorsOf(summarize(over)).map((item) => item.pid)).toEqual(['a']);
    const report = buildReport(playerView(over));
    expect(parseEncounterReport(JSON.parse(JSON.stringify(report)))).toEqual(report);
    expect(captorsOf(summarize(reportState(report))).map((item) => item.pid)).toEqual(['a']);
    // A pursuer players never saw is not named
    const hidden = { ...over, combatants: over.combatants.map((item) => (item.pid === 'a' ? { ...item, hidden: true } : item)) };
    expect(buildReport(playerView(hidden)).chase?.runners.find((end) => end.pid === 'mira')?.by).toEqual([]);
    expect(parseEncounterReport({ ...report, chase: { rounds: 1, runners: [{ pid: 'mira', side: 'quarry', fate: 'caught', by: [1] }] } })).toBeNull();
  });

  it('tells caught characters from caught opponents', () => {
    const pids = (fates: { pid: string; fate: 'caught' }[]) => caughtCharacters(derive([...lastTurn(), ev({ t: 'place', places: fates })])).map((item) => item.pid);
    expect(pids([{ pid: 'mira', fate: 'caught' }])).toEqual(['mira']);
    // Tam is an NPC; nobody else was caught
    expect(pids([{ pid: 'tam', fate: 'caught' }])).toEqual([]);
    expect(caughtCharacters(derive(lastTurn()))).toEqual([]);
  });

  it('names rounds of the encounter, also when the pursuit began in a later one', () => {
    const [start, join, inits, begun] = lastTurn();
    const events = [start, join, inits, ev({ t: 'turn', pid: 'a', round: 4 }), { ...begun, seq: ++seq }, ev({ t: 'turn', pid: 'b', round: 4 }), ev({ t: 'turn', pid: 'a', round: 5 }), ev({ t: 'place', places: [{ pid: 'mira', fate: 'caught' }] })];
    const running = derive(events);
    expect(running.track?.since).toBe(4);
    expect(trackEnds(running).find((end) => end.pid === 'mira')?.round).toBe(5);
    const over = derive([...events, ev({ t: 'chaseoff' })]).chaseMarks.at(-1);
    // How long the pursuit took stays a length of its own
    expect(over).toMatchObject({ kind: 'end', rounds: 2, round: 5 });
    expect(over?.kind === 'end' && over.runners.find((end) => end.pid === 'mira')?.round).toBe(5);
  });

  it('stands on the end screen and in the report', () => {
    const state = derive([...allGone(), ev({ t: 'chaseoff' }), ev({ t: 'end' })]);
    const summary = summarize(state);
    expect(summary.chase.map(({ combatant, end }) => [combatant.name, end.fate, end.round])).toEqual(expect.arrayContaining([['Mira', 'escaped', 2], ['Tam', 'caught', 2], ['Guard A', null, undefined]]));
    expect(summary.characters.map(({ combatant, outcome }) => [combatant.name, outcome])).toEqual([['Mira', 'escaped']]);
    expect(summaryPainting(summary, true)).toBe('event-escape');
    const report = buildReport(playerView(state));
    expect(report.chase).toMatchObject({ rounds: 2, round: 2 });
    const { round: _round, ...before } = report.chase!;
    const texts = { t: de.chase.log, abilities: de.rules.abilities, skills: de.rules.skills, lang: 'de' as const, say: sayTo(null, (pid) => pid, 'de') };
    const endLine = (chase: typeof before) => chaseLogLines({ chase: reportState({ ...report, chase }).chaseMarks[0] }, texts)[0];
    // Reports stored before name how long the pursuit took, as they did
    expect(parseEncounterReport({ ...report, chase: before })).not.toBeNull();
    expect(parseEncounterReport({ ...report, chase: { ...before, round: 0 } })).toBeNull();
    expect(endLine(before)).toBe('Die Verfolgung ist nach 2 Runden vorbei.');
    expect(endLine(report.chase!)).toBe('Die Verfolgung endet in Runde 2.');
    expect(parseEncounterReport(JSON.parse(JSON.stringify(report)))).toEqual(report);
    expect(buildReport(reportState(report))).toEqual(report);
    // The end of the pursuit is the last line of the log
    const line = { seq: 40, pid: 'mira', target: 'a', name: 'Dagger', kind: 'attack' as const, natural: 5, total: 8, critical: false, outcome: 'miss' as const, applied: 0 };
    expect(logActions(reportState({ ...report, lines: [line] })).map((action) => action.kind)).toEqual(['attack', 'chase']);
    expect(summarize(reportState(report)).chase.map(({ end }) => end)).toEqual(expect.arrayContaining(summary.chase.map(({ end }) => end)));
    for (const chase of [{ rounds: 0, runners: report.chase!.runners }, { rounds: 2, runners: [] }, { rounds: 2, runners: [{ pid: 'mira', side: 'quarry', fate: 'lost' }] }, { rounds: 2, runners: report.chase!.runners, perception: 14 }]) {
      expect(parseEncounterReport({ ...report, chase })).toBeNull();
    }
  });

  it('leaves out pursuers players never saw', () => {
    const state = derive([...allGone(), ev({ t: 'chaseoff' }), ev({ t: 'end' })]);
    const hidden = { ...state, combatants: state.combatants.map((item) => (item.pid === 'a' ? { ...item, hidden: true } : item)) };
    const report = buildReport(playerView(hidden));
    expect(report.chase?.runners.map((end) => end.pid)).not.toContain('a');
    expect(report.fighters.map((item) => item.pid)).not.toContain('a');
  });
});
