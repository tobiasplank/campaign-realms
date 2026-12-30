import { describe, expect, it } from 'vitest';
import { translate } from '../../../i18n';
import { en } from '../../../i18n/en';
import { sayTo } from '../../ui/address';
import { chaseLogLines } from '../chaseLog';
import { aimOf, chaseAttacks, chaseGrabs, chaseTurn, choiceOf, chosenOf, firstAim, reachOn, runEvent, saveAfter, strikesTaken, wayOf } from '../chaseTurn';
import type { AttackOption, DmEvent, EncounterEvent, PublicEvent } from '../events';
import { betterAbility, grabEvent, grabMods, grabSave, tearEvent } from '../grabbing';
import type { ChaseValues } from '../pursuit';
import { DEFAULT_PURSUIT_RULES as rules, roundRules } from '../pursuitRules';
import { defaultRoles } from '../pursuitSetup';
import { deriveState } from '../state';
import { summarize } from '../summary';
import { figureNumbers, hidingLine, layoutTrack, lineBeside, trackFigures } from '../trackView';

const DM = 'dm-user';
const PLAYER = 'player-user';
const MIRA = '01a24f67-bae7-77a8-bb61-c224b3b185b8';
const authority = { dmIds: new Set([DM]), owners: new Map([[MIRA, PLAYER]]) };
const state = (...events: (PublicEvent | DmEvent)[]) =>
  deriveState(
    events.map((event, index): EncounterEvent => ({ seq: index + 1, authorId: DM, scope: event.t === 'planned' ? 'gm' : 'all', createdAt: '2026-12-24T10:00:00Z', event })),
    authority,
  );

const guard = (number: number) => ({ pid: `g${number}`, name: `Guard ${number}`, side: 'enemies' as const, kind: 'monster' as const });
const join: PublicEvent = { t: 'join', combatants: [{ pid: 'mira', name: 'Mira', side: 'players', kind: 'pc', characterId: MIRA }, guard(1), guard(2), guard(3)] };
const inits: PublicEvent = { t: 'inits', rolls: ['mira', 'g1', 'g2', 'g3'].map((pid, index) => ({ pid, value: 18 - index, dice: [18 - index], mod: 0 })) };
const runner = (pid: string, at: number) => ({ pid, at, speed: 30, breath: 3 });
/** Mira 50 feet ahead of three guards */
const pursuit = (third = 0): PublicEvent => ({ t: 'pursuit', id: 'h1', quarry: ['mira'], pursuers: ['g1', 'g2', 'g3'], runners: [runner('mira', 50), runner('g1', 0), runner('g2', 0), runner('g3', third)], rules: roundRules(rules) });
const turn = (pid: string, round = 1): PublicEvent => ({ t: 'turn', pid, round });
const chase = (third = 0) => [join, inits, pursuit(third), turn('g1')];

/** Dice in the order given, each 1 to 20 */
const dice = (...faces: number[]) => {
  let index = 0;
  return () => faces[index++];
};
const body: ChaseValues = { speed: 30, run: 2, stealth: 0, conSave: 1, perception: 10, exhaustion: 0 };

describe('figures on the track', () => {
  it('shows equal creatures side by side as one figure', () => {
    const figures = trackFigures(state(...chase()));
    expect(figures.map(({ members, role, behind }) => [members.length, role, behind])).toEqual([[1, 'quarry', null], [3, 'pursuer', 50]]);
    expect(figureNumbers(figures[1].members)).toEqual({ stem: 'Guard', numbers: [1, 2, 3], range: true });
  });

  it('keeps apart whoever stands elsewhere, and marks the front runner', () => {
    const figures = trackFigures(state(...chase(10)));
    expect(figures.map(({ members, behind, front }) => [members.length, behind, front])).toEqual([[1, null, false], [1, 40, true], [2, 50, false]]);
    expect(figureNumbers(figures[2].members)).toMatchObject({ numbers: [1, 2], range: false });
    expect(figureNumbers(figures[1].members)).toBeNull();
  });

  it('puts the front at the right and moves up whoever would cover someone', () => {
    const layout = layoutTrack([90, 0, 5], 500, 100);
    expect(layout.places[0]).toEqual({ x: 450, lane: 0 });
    expect(layout.places[1]).toEqual({ x: 50, lane: 0 });
    expect(layout.places[2].lane).toBe(1);
    expect(layout.lanes).toBe(2);
    expect(layout.spots.map((spot) => spot.feet)).toEqual([0, 5, 90]);
    // A close race does not fill the whole width
    expect(layoutTrack([5, 0], 500, 100).places[1].x).toBeGreaterThan(350);
  });

  it('leaves out the words a line would touch', () => {
    const size = { width: 100, height: 140 };
    const layout = { places: [{ x: 50, lane: 0 }, { x: 200, lane: 1 }], lanes: 2 };
    expect(lineBeside(layout, 400, size)).toEqual([{ top: 0, height: 280 }]);
    // In the lower row down to the ground, in the upper row only beside the words
    expect(lineBeside(layout, 104, size)).toEqual([{ top: 0, height: 190 }]);
    expect(lineBeside(layout, 200, size)).toEqual([{ top: 0, height: 50 }, { top: 140, height: 140 }]);
  });

  it('draws the line behind which a quarry may hide', () => {
    const running = state(...chase());
    expect(hidingLine(running, trackFigures(running))).toBe(50 - rules.escapeFeet);
  });
});

describe('a turn in a pursuit', () => {
  it('knows the way, the breath, the quarry and who may run along', () => {
    const own = chaseTurn(state(...chase()), 'g1');
    if (!own) throw new Error('no turn');
    expect(own).toMatchObject({ role: 'pursuer', feet: 30, ran: false, acted: false, aims: [{ pid: 'mira', feet: 50 }] });
    expect(own.mates.map((mate) => mate.pid)).toEqual(['g2', 'g3']);
    expect([wayOf(own, null), wayOf(own, 'action'), wayOf(own, 'both')]).toEqual([30, 60, 90]);
    expect(saveAfter(own, 'action')).toBeNull();
    expect(saveAfter({ ...own, runner: { ...own.runner, sprints: 3 } }, 'action')).toBeGreaterThan(0);
    expect(chaseTurn(state(join, inits, turn('g1')), 'g1')).toBeNull();
  });

  it('stops a pursuer beside its quarry and rolls no push it does not need', () => {
    const running = state(...chase());
    const event = runEvent(running, ['g1', 'g2'], { sprint: 'action', push: true, aim: 'mira' }, () => body, dice(20));
    expect(event.runs).toEqual([{ pid: 'g1', feet: 50, sprint: 'action' }, { pid: 'g2', feet: 50, sprint: 'action' }]);
  });

  it('rolls one push for everyone who runs together', () => {
    const running = state(join, inits, { ...pursuit(), runners: [runner('mira', 200), runner('g1', 0), runner('g2', 0), runner('g3', 0)] } as PublicEvent, turn('g1'));
    const event = runEvent(running, ['g1', 'g2'], { sprint: 'action', push: true, aim: 'mira' }, () => body, dice(14, 1));
    expect(event.runs.map((run) => [run.feet, run.push])).toEqual([[60, { mode: 'normal', dice: [14], mod: 2 }], [60, { mode: 'normal', dice: [14], mod: 2 }]]);
  });

  it('asks for the save when the breath is used up', () => {
    const tired = state(join, inits, { ...pursuit(), runners: [{ ...runner('mira', 50), breath: 1 }, runner('g1', 0), runner('g2', 0), runner('g3', 0)] } as PublicEvent, turn('mira'), { t: 'run', round: 1, runs: [{ pid: 'mira', feet: 60, sprint: 'action' }] }, turn('mira', 2));
    const event = runEvent(tired, ['mira'], { sprint: 'action', push: false, aim: null }, () => body, dice(7));
    expect(event.runs).toEqual([{ pid: 'mira', feet: 60, sprint: 'action', con: { mode: 'normal', dice: [7], mod: 1 } }]);
  });
});

describe('attacks over the distance', () => {
  const running = state(...chase());
  it('tells what is missing and when it is far or too close', () => {
    expect(reachOn(running, 'g1', 'mira', { reach: 5 })).toEqual({ feet: 50, missing: 45, far: false, close: false });
    expect(reachOn(running, 'g1', 'mira', { range: [30, 120] })).toEqual({ feet: 50, missing: 0, far: true, close: false });
    expect(reachOn(running, 'g1', 'g2', { range: [30, 120] })).toMatchObject({ missing: 0, close: true });
    expect(reachOn(running, 'g1', 'mira', {})).toMatchObject({ missing: 0 });
    expect(reachOn(state(join, inits), 'g1', 'mira', { reach: 5 })).toBeNull();
  });

  it('offers a thrown weapon apart from its blow', () => {
    const own = chaseTurn(running, 'g1');
    if (!own) throw new Error('no turn');
    const attacks = chaseAttacks(running, own, [{ name: 'Spear', toHit: 3, damage: '1d6+1', reach: 5, range: [20, 60] }], (name) => `${name}, thrown`);
    expect(attacks.map(({ option, base, usable }) => [option.name, base, usable])).toEqual([['Spear, thrown', 'Spear', true], ['Spear', 'Spear', false]]);
    // A bow in its normal range stands before the long throw with Disadvantage
    const far = chaseAttacks(running, own, [{ name: 'Dart', toHit: 3, damage: '1d4', ranged: true, range: [5, 60] }, { name: 'Bow', toHit: 3, damage: '1d6', ranged: true, range: [80, 320] }], (name) => name);
    expect(far.map(({ option }) => option.name)).toEqual(['Bow', 'Dart']);
  });
});

describe('what was chosen while others move', () => {
  const weapons: AttackOption[] = [{ name: 'Bow', toHit: 3, damage: '1d6', ranged: true, range: [80, 320] }, { name: 'Spear', toHit: 3, damage: '1d6+1', reach: 5, range: [20, 60] }];
  /** Mira stands `feet` ahead of the first guard */
  const at = (feet: number, ...more: PublicEvent[]) => {
    const now = state(join, inits, { ...pursuit(), runners: [runner('mira', feet), runner('g1', 0), runner('g2', 0), runner('g3', 0)] } as PublicEvent, turn('g1'), ...more);
    const own = chaseTurn(now, 'g1');
    if (!own) throw new Error('no turn');
    return { now, own, attacks: chaseAttacks(now, own, weapons, (name) => `${name}, thrown`) };
  };

  it('stays the same attack when the order changes', () => {
    const before = at(40).attacks;
    const thrown = before.find((entry) => entry.option.name === 'Spear, thrown');
    const after = at(5).attacks;
    expect(after.findIndex((entry) => entry.key === thrown?.key)).not.toBe(before.findIndex((entry) => entry.key === thrown?.key));
    expect(chosenOf(after, thrown?.key ?? null)?.option.name).toBe('Spear, thrown');
  });

  it('outlasts attacks and grabs of others, and ends with the turn', () => {
    const keyAfter = (...more: PublicEvent[]) => {
      const { now, own } = at(5, ...more);
      return choiceOf(now, own);
    };
    const before = keyAfter();
    const grab: PublicEvent = { t: 'grab', pid: 'mira', target: 'g2', dc: 12, way: 'hold', cost: 'reaction' };
    expect(at(5, grab).now.grabs).toHaveLength(1);
    expect(keyAfter(grab)).toBe(before);
    expect(keyAfter(grab, { t: 'cond', pid: 'g2', condition: 'prone', on: true })).toBe(before);
    expect(keyAfter(turn('g1', 2))).not.toBe(before);
  });

  it('keeps attacks of the same name apart', () => {
    const { now, own } = at(5);
    const keys = chaseAttacks(now, own, [weapons[0], weapons[0], weapons[1]], (name) => name).map((entry) => entry.key);
    expect(new Set(keys).size).toBe(4);
  });

  it('puts nothing in the place of an attack or a target that no longer works', () => {
    const blow = at(5).attacks.find((entry) => entry.option.name === 'Spear');
    expect(chosenOf(at(40).attacks, blow?.key ?? null)).toBeNull();
    const reached = (missing: number) => ({ feet: 5 + missing, missing, far: false, close: false });
    const targets = [{ pid: 'a', reached: reached(0) }, { pid: 'b', reached: reached(10) }];
    expect(aimOf(targets, 'b')).toBeNull();
    expect(aimOf(targets, 'a')?.pid).toBe('a');
    expect([firstAim(targets), firstAim(targets, 'b'), firstAim([{ ...targets[0], waits: true }])]).toEqual(['a', 'a', null]);
  });

  it('counts an attack without uses as not possible', () => {
    const { now, own } = at(5);
    const tired = { ...own, item: { ...own.item, resources: [{ key: 'spear', name: 'Spear', max: 1, spent: 1 }] } } as typeof own;
    expect(chaseAttacks(now, tired, [weapons[1]], (name) => name).map(({ spent, usable }) => [spent, usable])).toEqual([[true, false], [true, false]]);
  });

  it('offers no grab the fight would drop', () => {
    const { now, own } = at(5);
    expect(chaseGrabs(now, own)).toMatchObject({ usable: true, barred: null });
    expect(chaseGrabs(at(40).now, at(40).own).usable).toBe(false);
    const open = at(5, { t: 'grab', pid: 'g1', target: 'mira', dc: 12, way: 'hold' });
    expect(chaseGrabs(open.now, open.own)).toMatchObject({ usable: false, barred: null, targets: [{ pid: 'mira', waits: true }] });
    const dazed = at(5, { t: 'cond', pid: 'g1', condition: 'stunned', on: true });
    expect(chaseGrabs(dazed.now, dazed.own)).toMatchObject({ usable: false, barred: 'stunned' });
  });
});

describe('sending a grab', () => {
  it('uses the Reaction outside the own turn, and nothing as part of the Dash', () => {
    expect(grabEvent({ turn: 'g1' }, 'g1', 'mira', 12, 'hold')).toEqual({ t: 'grab', pid: 'g1', target: 'mira', dc: 12, way: 'hold' });
    expect(grabEvent({ turn: 'mira' }, 'g1', 'mira', 12, 'prone')).toMatchObject({ cost: 'reaction' });
    expect(grabEvent({ turn: 'g1' }, 'g1', 'mira', 12, 'hold', true)).toEqual({ t: 'grab', pid: 'g1', target: 'mira', dc: 12, way: 'hold', run: true });
  });

  it('lowers saves by 2 for each level of Exhaustion and takes the better ability', () => {
    expect(grabMods({ str: 1, dex: 4 }, 2)).toEqual({ str: -3, dex: 0 });
    expect(betterAbility({ str: 1, dex: 4 })).toBe('dex');
    expect(betterAbility({ str: 2, dex: 2 })).toBe('str');
    expect(grabSave({ seq: 7, target: 'mira', mode: 'advantage' }, 'dex', { str: 0, dex: 4 }, dice(3, 15))).toEqual({ t: 'save', act: 7, pid: 'mira', mode: 'advantage', dice: [3, 15], mod: 4, ability: 'dex' });
    expect(tearEvent({ by: 'g1', target: 'mira' }, 5, dice(9))).toEqual({ t: 'break', pid: 'mira', by: 'g1', mode: 'normal', dice: [9], mod: 5 });
  });

  it('counts attacks and grabs against the attacks of one action', () => {
    const grab: PublicEvent = { t: 'grab', pid: 'g1', target: 'mira', dc: 12, way: 'hold' };
    expect(strikesTaken(state(join, inits, turn('g1'), grab), 'g1')).toBe(1);
    expect(strikesTaken(state(join, inits, turn('g1'), grab, turn('g2')), 'g1')).toBe(0);
  });
});

describe('a prepared pursuit', () => {
  it('opens with who flees', () => {
    expect(state(join, { t: 'planned', quarry: 'opponents', distance: 45 }).planned).toEqual({ quarry: 'opponents', distance: 45 });
    expect([...defaultRoles(state(join), 'opponents')].slice(0, 2)).toEqual([['mira', 'pursuer'], ['g1', 'quarry']]);
    expect([...defaultRoles(state(join))].slice(0, 2)).toEqual([['mira', 'quarry'], ['g1', 'pursuer']]);
  });
});

describe('the end of a pursuit', () => {
  const over = (fate: 'escaped' | 'caught') => state(...chase(), { t: 'chaseoff', fates: [{ pid: 'mira', fate }] });
  it('tells the summary who got away', () => {
    expect(summarize(over('escaped')).partyEscaped).toBe(true);
    expect(summarize(over('caught')).partyEscaped).toBe(false);
  });

  it('is written down in words', () => {
    const texts = { t: en.chase.log, abilities: en.rules.abilities, skills: en.rules.skills, lang: 'en' as const, say: sayTo(null, (pid) => pid, 'en') };
    const lines = over('escaped').chaseMarks.map((chaseMark) => chaseLogLines({ chase: chaseMark }, texts));
    expect(lines[0][1]).toContain('mira');
    expect(lines.at(-1)?.[0]).toBe(translate('en', 'chase.log.endRound', { round: 1 }));
    expect(lines.at(-1)?.[1]).toContain('mira');
  });

  it('is written in whole sentences for the one it is about', () => {
    const wordsFor = (you: string, fate: 'escaped' | 'caught' = 'caught') => {
      const texts = { t: en.chase.log, abilities: en.rules.abilities, skills: en.rules.skills, lang: 'en' as const, say: sayTo(you, (pid) => pid, 'en') };
      return over(fate).chaseMarks.flatMap((chaseMark) => chaseLogLines({ chase: chaseMark }, texts));
    };
    expect(wordsFor('mira')).toContain('You were caught.');
    expect(wordsFor('mira', 'escaped')).toContain('You have escaped.');
    expect(wordsFor('mira').some((line) => line.startsWith('You flee from g1'))).toBe(true);
    expect(wordsFor('mira').join(' ')).not.toContain('mira');
    expect(wordsFor('g1').some((line) => line.startsWith('You are after mira') && line.includes('Also pursuing: g2 and g3.'))).toBe(true);
  });

  it('says who grabs, runs and tears loose', () => {
    const forReader = (you: string | null) => ({ t: en.chase.log, abilities: en.rules.abilities, skills: en.rules.skills, lang: 'en' as const, say: sayTo(you, (pid) => pid, 'en') });
    const run = { chase: { seq: 1, kind: 'run', run: { seq: 1, pid: 'mira', round: 1, feet: 60, sprint: 'action', push: null, strain: null, from: 0, past: [], lost: 0 } } } as unknown as Parameters<typeof chaseLogLines>[0];
    const tear = { tear: { seq: 2, pid: 'mira', by: 'g1', total: 16, dc: 12, success: true } } as unknown as Parameters<typeof chaseLogLines>[0];
    const grab = { grab: { seq: 3, pid: 'g1', target: 'mira', way: 'hold', dc: 12, outcome: 'pending' } } as unknown as Parameters<typeof chaseLogLines>[0];
    expect(chaseLogLines(run, forReader('mira'))[0]).toMatch(/^You sprint /);
    expect(chaseLogLines(run, forReader(null))[0]).toMatch(/^Sprints /);
    expect(chaseLogLines(tear, forReader('mira'))).toEqual(['You tear loose from g1: 16 against DC 12.']);
    expect(chaseLogLines(tear, forReader('g1'))).toEqual(['Tears loose from you: 16 against DC 12.']);
    expect(chaseLogLines(grab, forReader('mira'))[0]).toBe('Grabs you.');
    expect(chaseLogLines(grab, forReader('g1'))[0]).toBe('You grab mira.');
  });
});
