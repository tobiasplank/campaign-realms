import { describe, expect, it } from 'vitest';
import { parsePublicEvent, type DmEvent, type EncounterEvent, type GrabEvent, type PublicEvent, type PursuitEvent } from '../events';
import { spellReach } from '../spellActions';
import { DEFAULT_PURSUIT_RULES as rules, roundRules } from '../pursuitRules';
import { monsterChase } from '../pursuit';
import { sidesAfter } from '../pursuitSetup';
import { decidedResult, deriveState, nextTurn } from '../state';

const DM = 'dm-user';
const PLAYER = 'player-user';
const MIRA = '01a24f67-bae7-77a8-bb61-c224b3b185b8';
const authority = { dmIds: new Set([DM]), owners: new Map([[MIRA, PLAYER]]) };
let seq = 0;
const ev = (event: PublicEvent | DmEvent, authorId = DM, scope: 'all' | 'gm' = 'all'): EncounterEvent => ({ seq: ++seq, authorId, scope, createdAt: '2026-12-24T10:00:00Z', event });
/** Numbers the events by their place in the list, and what they say about each other with them */
function state(events: EncounterEvent[]) {
  const place = (old: number) => events.findIndex((entry) => entry.seq === old) + 1;
  const named = ({ event }: EncounterEvent): EncounterEvent['event'] => {
    if (event.t === 'save') return { ...event, act: place(event.act) };
    if (event.t === 'withdraw') return { ...event, event: place(event.event) };
    return event.t === 'pcstate' && event.applied ? { ...event, applied: place(event.applied) } : event;
  };
  return deriveState(events.map((entry, index) => ({ ...entry, seq: index + 1, event: named(entry) })), authority);
}
const turn = (pid: string, round: number) => ev({ t: 'turn', pid, round });
const grab = (change: Partial<GrabEvent> = {}, author = DM) => ev({ t: 'grab', pid: 'guard', target: 'mira', dc: 12, way: 'hold', ...change }, author);
const save = (act: EncounterEvent, die: number, pid = 'mira', author = PLAYER) => ev({ t: 'save', act: act.seq, pid, mode: 'normal', dice: [die], mod: 0, ability: 'dex' }, author);
const tear = (die: number, author = PLAYER) => ev({ t: 'break', pid: 'mira', by: 'guard', mode: 'normal', dice: [die], mod: 0 }, author);

const fight = (): EncounterEvent[] => [
  ev({ t: 'join', combatants: [{ pid: 'mira', name: 'Mira', side: 'players', kind: 'pc', characterId: MIRA }, { pid: 'guard', name: 'Guard', side: 'enemies', kind: 'monster' }, { pid: 'blade', name: 'Hale', side: 'enemies', kind: 'monster' }] }),
  ev({ t: 'inits', rolls: [{ pid: 'mira', value: 18, dice: [18], mod: 0 }, { pid: 'guard', value: 10, dice: [10], mod: 0 }, { pid: 'blade', value: 5, dice: [5], mod: 0 }] }),
];
const runner = (pid: string, at: number) => ({ pid, at, speed: 30, breath: 3 });
const pursuit = (mira = 50): PursuitEvent => ({ t: 'pursuit', id: 'h1', quarry: ['mira'], pursuers: ['guard', 'blade'], runners: [runner('mira', mira), runner('guard', 0), runner('blade', 0)], rules: roundRules(rules) });
const chase = (mira = 50) => [...fight(), ev(pursuit(mira)), turn('mira', 1)];
const run = (pids: string[], feet: number, round = 1, sprint = true) => ev({ t: 'run', round, runs: pids.map((pid) => ({ pid, feet, ...(sprint ? { sprint: 'action' as const } : {}) })) });
const conditions = (events: EncounterEvent[], pid = 'mira') => state(events).combatants.find((item) => item.pid === pid)?.conditions;
const fate = (events: EncounterEvent[], pid = 'mira') => state(events).track?.runners.find((item) => item.pid === pid)?.fate;

describe('events of grabbing', () => {
  it('parses them strictly', () => {
    const ok = { t: 'grab', pid: 'guard', target: 'mira', dc: 12, way: 'hold' };
    expect(parsePublicEvent(ok)).toEqual(ok);
    for (const wrong of [{ target: 'guard' }, { dc: 0 }, { way: 'throw' }, { run: false }, { run: true, way: 'prone' }, { run: true, cost: 'bonus' }, { cost: 'action' }, { extra: 1 }]) expect(parsePublicEvent({ ...ok, ...wrong })).toBeNull();
    for (const wrong of [
      { t: 'break', pid: 'mira', by: 'mira', mode: 'normal', dice: [3], mod: 0 },
      { t: 'break', pid: 'mira', by: 'guard', mode: 'normal', dice: [3, 4], mod: 0 },
      { t: 'letgo', by: 'guard', target: 'guard' },
      { t: 'away', pid: 'mira' },
      { t: 'place', places: [] },
      { t: 'place', places: [{ pid: 'mira' }] },
      { t: 'place', places: [{ pid: 'mira', at: 0.5 }] },
      { t: 'place', places: [{ pid: 'mira', at: 5 }, { pid: 'mira', at: 10 }] },
      { t: 'chaseoff', fates: [{ pid: 'mira', fate: 'stopped' }] },
      { t: 'save', act: 1, pid: 'mira', mode: 'normal', dice: [3], mod: 0, ability: 'con' },
    ]) expect(parsePublicEvent(wrong)).toBeNull();
  });
});

describe('Grapple and Shove in every fight', () => {
  it('holds on a failed save until the target tears loose', () => {
    const act = grab();
    const start = [...fight(), turn('guard', 1), act];
    expect(state(start).grabs[0]).toMatchObject({ outcome: 'pending', mode: 'normal', run: false });
    expect(state(start).combatants.find((item) => item.pid === 'guard')?.spent).toEqual(['action']);
    expect(state([...start, save(act, 12)]).grabs[0].outcome).toBe('resisted');
    const held = [...start, save(act, 11)];
    expect(conditions(held)).toEqual(['grappled']);
    expect(state(held).pcEffects.at(-1)).toMatchObject({ pid: 'mira', change: 'condition', condition: 'grappled', on: true });
    const later = [...held, turn('mira', 2)];
    expect(state([...later, tear(11)])).toMatchObject({ breaks: [{ success: false, total: 11, dc: 12 }], holds: [{ by: 'guard' }] });
    expect(state([...later, tear(11)]).combatants.find((item) => item.pid === 'mira')?.spent).toEqual(['action']);
    expect(conditions([...later, tear(12)])).toEqual([]);
  });

  it('answers a grab once, and only by whoever it is about', () => {
    const act = grab();
    const start = [...fight(), turn('guard', 1), act];
    expect(state([...start, save(act, 1, 'mira', 'intruder')]).grabs[0].outcome).toBe('pending');
    expect(state([...start, save(act, 1, 'blade', DM)]).grabs[0].outcome).toBe('pending');
    expect(state([...start, save(act, 20), save(act, 1)]).grabs[0].outcome).toBe('resisted');
    expect(state([...fight(), turn('mira', 1), grab({}, PLAYER)]).grabs).toEqual([]);
    expect(state([...start, grab()]).grabs).toHaveLength(1);
    // Tearing loose waits for the own turn
    expect(state([...start, save(act, 1), tear(20)]).breaks).toEqual([]);
  });

  it('knocks prone, pushes, and lets go', () => {
    const prone = grab({ way: 'prone' });
    expect(conditions([...fight(), turn('guard', 1), prone, save(prone, 1)])).toEqual(['prone']);
    const push = grab({ way: 'push' });
    expect(conditions([...fight(), turn('guard', 1), push, save(push, 1)])).toEqual([]);
    const act = grab();
    const held = [...fight(), turn('guard', 1), act, save(act, 1)];
    expect(conditions([...held, ev({ t: 'letgo', by: 'guard', target: 'mira' })])).toEqual([]);
    expect(conditions([...held, ev({ t: 'letgo', by: 'guard', target: 'mira' }, PLAYER)])).toEqual(['grappled']);
  });

  it('tears loose once a turn', () => {
    const act = grab();
    const held = [...fight(), turn('guard', 1), act, save(act, 1), turn('mira', 2)];
    expect(state([...held, tear(3), tear(20)])).toMatchObject({ breaks: [{ success: false }], holds: [{ by: 'guard' }] });
    expect(conditions([...held, tear(3), turn('mira', 3), tear(20)])).toEqual([]);
  });

  it('takes back only what the grab changed', () => {
    const back = (act: EncounterEvent) => ev({ t: 'withdraw', event: act.seq }, PLAYER);
    const mine = (change: Partial<GrabEvent> = {}) => grab({ pid: 'mira', target: 'guard', ...change }, PLAYER);
    const fails = (act: EncounterEvent) => save(act, 1, 'guard', DM);
    const cond = (condition: 'prone' | 'grappled', on: boolean) => ev({ t: 'cond', pid: 'guard', condition, on });
    const start = [...fight(), turn('mira', 1)];
    const prone = mine({ way: 'prone' });
    expect(conditions([...start, prone, fails(prone), back(prone)], 'guard')).toEqual([]);
    // Already on the ground, or down again for another reason
    expect(conditions([...start, cond('prone', true), prone, fails(prone), back(prone)], 'guard')).toEqual(['prone']);
    expect(conditions([...start, prone, fails(prone), cond('prone', false), cond('prone', true), back(prone)], 'guard')).toEqual(['prone']);
    const [one, two] = [mine(), mine({ dc: 15 })];
    const twice = [...start, one, fails(one), turn('mira', 2), two, fails(two)];
    expect(state(twice).holds).toMatchObject([{ dc: 15 }]);
    expect(state([...twice, back(two)]).holds).toMatchObject([{ by: 'mira', dc: 12, round: 1 }]);
    expect(conditions([...twice, back(two)], 'guard')).toEqual(['grappled']);
    expect(conditions([...start, one, fails(one), back(one)], 'guard')).toEqual([]);
    const before = state([...start, cond('grappled', true), one, fails(one), back(one)]);
    expect(before.holds).toEqual([]);
    expect(before.combatants.find((item) => item.pid === 'guard')?.conditions).toEqual(['grappled']);
  });

  it('ends a hold with whoever holds, and keeps it while someone else does', () => {
    const [one, two] = [grab(), grab({ pid: 'blade' })];
    const held = [...fight(), turn('guard', 1), one, save(one, 1), turn('blade', 1), two, save(two, 1)];
    const guardDown = [...held, ev({ t: 'health', pid: 'guard', state: 'defeated' })];
    expect(state(guardDown).holds.map((hold) => hold.by)).toEqual(['blade']);
    expect(conditions(guardDown)).toEqual(['grappled']);
    expect(conditions([...guardDown, ev({ t: 'cond', pid: 'blade', condition: 'stunned', on: true })])).toEqual([]);
    expect(state([...held, ev({ t: 'cond', pid: 'mira', condition: 'grappled', on: false })]).holds).toEqual([]);
    expect(conditions([...held, ev({ t: 'leave', pid: 'guard' }), ev({ t: 'leave', pid: 'blade' })])).toEqual([]);
  });

  it('ends every hold with the encounter, on the sheet too', () => {
    const act = grab();
    const over = [...fight(), turn('guard', 1), act, save(act, 3), ev({ t: 'end' })];
    expect(state(over).holds).toEqual([]);
    expect(state(over).pcEffects.at(-1)).toMatchObject({ pid: 'mira', condition: 'grappled', on: false });
  });

  it('survives a report the owner sent before booking the hold', () => {
    const act = grab();
    const answer = save(act, 1);
    const held = [...fight(), turn('guard', 1), act, answer];
    const report = (applied: number) => ev({ t: 'pcstate', pid: 'mira', applied, hp: 10, hpMax: 10, temp: 0, dying: false, dead: false, conditions: [], deathSaves: { successes: 0, failures: 0 } }, PLAYER);
    expect(state([...held, report(act.seq)]).holds).toHaveLength(1);
    expect(state([...held, report(answer.seq)]).holds).toEqual([]);
  });

  it('is taken back with what it did', () => {
    const act = grab({ pid: 'mira', target: 'guard' }, PLAYER);
    const held = [...fight(), turn('mira', 1), act, save(act, 1, 'guard', DM)];
    expect(conditions(held, 'guard')).toEqual(['grappled']);
    const back = [...held, ev({ t: 'withdraw', event: act.seq }, PLAYER)];
    expect(conditions(back, 'guard')).toEqual([]);
    expect(state(back).combatants[0].spent).toEqual([]);
  });
});

describe('catching on the track', () => {
  it('grabs from beside only, and once as part of a Dash', () => {
    // Out of reach
    expect(state([...chase(), turn('guard', 1), grab()]).grabs).toEqual([]);
    const near = [...chase(60), turn('guard', 1)];
    expect(state([...near, grab({ run: true })]).grabs).toEqual([]);
    const ran = [...near, run(['guard'], 60)];
    expect(state([...ran, grab({ run: true })]).grabs).toMatchObject([{ run: true, mode: 'advantage' }]);
    const act = grab({ run: true });
    expect(state([...ran, act, save(act, 20), grab({ run: true })]).grabs).toHaveLength(1);
    // Without a sprint, and a player for someone else's
    expect(state([...chase(30), turn('guard', 1), run(['guard'], 30, 1, false), grab({ run: true })]).grabs).toEqual([]);
    expect(state([...ran, grab({ run: true }, PLAYER)]).grabs).toEqual([]);
  });

  it('takes the Advantage away beside a second pursuer', () => {
    const both = [...chase(60), turn('guard', 1), run(['guard', 'blade'], 60)];
    expect(state([...both, grab({ run: true })]).grabs[0].mode).toBe('normal');
  });

  const held = () => {
    const act = grab({ run: true });
    return [...chase(60), turn('guard', 1), run(['guard'], 60), act, save(act, 1)];
  };

  it('catches whoever is still held at the end of the next round', () => {
    const second = [...held(), turn('blade', 1), turn('mira', 2)];
    expect(fate(second)).toBeNull();
    // Nobody held runs
    expect(state([...second, run(['mira'], 0, 2, false)]).track?.runners[0].position).toBe(60);
    const late = [...second, turn('guard', 2), turn('blade', 2)];
    expect(nextTurn(state(late))).toEqual({ pid: 'guard', round: 3 });
    const third = [...late, turn('guard', 3)];
    expect(fate(third)).toBe('caught');
    expect(state(third).chaseMarks.at(-1)).toMatchObject({ kind: 'fate', pid: 'mira', fate: 'caught' });
    expect(fate([...second, tear(12), turn('guard', 2), turn('blade', 2), turn('guard', 3)])).toBeNull();
  });

  it('lets go when the DM moves someone away', () => {
    expect(conditions([...held(), ev({ t: 'place', places: [{ pid: 'mira', at: 100 }] })])).toEqual([]);
    expect(state([...held(), ev({ t: 'place', places: [{ pid: 'mira', at: 100 }] }, PLAYER)]).holds).toHaveLength(1);
  });

  it('gives up the run, not the fight', () => {
    const gone = [...chase(), ev({ t: 'giveup', pid: 'mira', on: true }, PLAYER)];
    expect(fate(gone)).toBe('caught');
    expect(state(gone).combatants[0].gaveUp).toBe(false);
    expect(fate([...chase(), ev({ t: 'giveup', pid: 'blade', on: true })], 'blade')).toBe('stopped');
    // Confirmed on two devices, also when the pursuit is over in between
    const run = ev({ t: 'giveup', pid: 'mira', on: true, run: true });
    for (const events of [[...gone, run], [...gone, ev({ t: 'giveup', pid: 'mira', on: true })], [...gone, ev({ t: 'chaseoff' }), run]]) {
      const twice = state(events);
      expect(twice.combatants[0].gaveUp).toBe(false);
      expect(twice.accepted).not.toContain(events.length);
      expect(decidedResult(twice)).toBeNull();
    }
    expect(state([...fight(), turn('mira', 1), ev({ t: 'giveup', pid: 'mira', on: true }, PLAYER)]).combatants[0].gaveUp).toBe(true);
    expect(parsePublicEvent({ t: 'giveup', pid: 'mira', on: true, run: true })).toEqual({ t: 'giveup', pid: 'mira', on: true, run: true });
    for (const wrong of [{ on: false, run: true }, { on: true, run: false }]) expect(parsePublicEvent({ t: 'giveup', pid: 'mira', ...wrong })).toBeNull();
    expect(state([...gone, turn('blade', 1)]).track && nextTurn(state([...gone, turn('blade', 1)]))).toEqual({ pid: 'guard', round: 2 });
  });
});

describe('changing sides and joining at once', () => {
  it('sends sides that still belong together', () => {
    const before = state(chase());
    expect(sidesAfter(before, new Map(), new Map())).toEqual({ quarry: ['mira'], pursuers: ['guard', 'blade'] });
    // The only quarry is taken out: someone else has to flee
    const gone = new Map([['mira', { fate: 'gone' as const }]]);
    expect(sidesAfter(before, gone, new Map())).toEqual({ quarry: [], pursuers: ['guard', 'blade'] });
    expect(sidesAfter(before, gone, new Map([['tam', { role: 'quarry' as const }]]))).toEqual({ quarry: ['tam'], pursuers: ['guard', 'blade'] });
    // Someone caught still belongs to its side, whoever changes sides counts on the new one
    expect(sidesAfter(before, new Map([['mira', { fate: 'caught' as const }], ['blade', { role: 'quarry' as const }]]), new Map())).toEqual({ quarry: ['mira', 'blade'], pursuers: ['guard'] });
  });
});

describe('the course of a pursuit', () => {
  it('skips the turn of creatures that ran with another one', () => {
    const together = [...chase(), turn('guard', 1), run(['guard', 'blade'], 60)];
    expect(nextTurn(state(together))).toEqual({ pid: 'mira', round: 2 });
    expect(nextTurn(state([...chase(), turn('guard', 1), run(['guard'], 60)]))).toEqual({ pid: 'blade', round: 1 });
    // In the next round it acts again
    expect(nextTurn(state([...together, turn('mira', 2), turn('guard', 2)]))).toEqual({ pid: 'blade', round: 2 });
  });

  it('stands up for half the Speed', () => {
    const prone = [...fight(), ev(pursuit()), ev({ t: 'cond', pid: 'mira', condition: 'prone', on: true }), turn('mira', 1)];
    expect(state([...prone, run(['mira'], 60)]).track?.runners[0].position).toBe(50);
    const up = [...prone, run(['mira'], 45)];
    expect(state(up).track?.runners[0].position).toBe(95);
    expect(conditions(up)).toEqual([]);
  });

  it('changes sides, fates and participants by hand', () => {
    const change = (...places: Extract<PublicEvent, { t: 'place' }>['places']) => state([...chase(), ev({ t: 'place', places })]).track;
    expect(change({ pid: 'blade', role: 'quarry' })?.pursuits[0]).toMatchObject({ quarry: ['mira', 'blade'], pursuers: ['guard'] });
    expect(change({ pid: 'blade', fate: 'stopped' }, { pid: 'mira', at: 20 })?.runners).toMatchObject([{ position: 20 }, {}, { fate: 'stopped', out: 1 }]);
    expect(change({ pid: 'blade', fate: 'gone' })?.runners).toHaveLength(2);
    expect(change({ pid: 'ghost', at: 5 })?.runners).toHaveLength(3);
    const back = [...chase(), ev({ t: 'place', places: [{ pid: 'mira', fate: 'escaped' }] }), ev({ t: 'place', places: [{ pid: 'mira', fate: 'running' }] })];
    expect(state(back).track?.runners[0]).toMatchObject({ out: null, fate: null });
  });

  it('lets others join after someone was removed from the fight', () => {
    const wolf = ev({ t: 'join', combatants: [{ pid: 'wolf', name: 'Wolf', side: 'enemies', kind: 'monster' }] });
    const removed = [...chase(), ev({ t: 'leave', pid: 'guard' }), wolf];
    const [known] = state(removed).track?.pursuits ?? [];
    expect(known).toMatchObject({ quarry: ['mira'], pursuers: ['blade'] });
    const { track } = state([...removed, ev({ ...pursuit(), quarry: known.quarry, pursuers: [...known.pursuers, 'wolf'], runners: [runner('wolf', 0)] })]);
    expect(track?.runners.map((entry) => entry.pid)).toEqual(['mira', 'blade', 'wolf']);
    expect(track?.pursuits[0].pursuers).toEqual(['blade', 'wolf']);
  });

  it('ends with what became of everyone; whoever escaped is away from the fight', () => {
    const over = [...chase(), ev({ t: 'chaseoff', fates: [{ pid: 'mira', fate: 'escaped' }] })];
    const after = state(over);
    expect(after.track).toBeNull();
    expect(after.chaseMarks.at(-1)).toMatchObject({ kind: 'end', rounds: 1, runners: [{ pid: 'mira', side: 'quarry', fate: 'escaped' }, { pid: 'guard', side: 'pursuer', fate: null }, { pid: 'blade' }] });
    expect(after.combatants[0].away).toBe(true);
    expect(nextTurn(state([...over, turn('blade', 1)]))).toEqual({ pid: 'guard', round: 2 });
    expect(state([...over, ev({ t: 'away', pid: 'mira', on: false }, PLAYER)]).combatants[0].away).toBe(true);
    expect(state([...over, ev({ t: 'away', pid: 'mira', on: false })]).combatants[0].away).toBe(false);
  });

  it('counts opponents who got away as gone', () => {
    const away = [...chase(), ev({ t: 'away', pid: 'guard', on: true }), ev({ t: 'away', pid: 'blade', on: true })];
    expect(decidedResult(state(chase()))).toBeNull();
    expect(decidedResult(state(away))).toBe('victory');
  });
});

describe('values for grabbing and reach', () => {
  it('reads the DC of a grab from a stat block', () => {
    expect(monsterChase({ proficiencyBonus: 2, abilities: { str: { score: 15 }, dex: { score: 10 }, con: { score: 12, save: 1 } } })?.grab).toBe(12);
  });

  it('reads how far a spell gets', () => {
    expect(spellReach('Touch')).toEqual({ reach: 5 });
    expect(spellReach('60 feet')).toEqual({ range: [60, 60] });
    expect(spellReach('Self')).toEqual({});
    expect(spellReach(undefined)).toEqual({});
  });
});
