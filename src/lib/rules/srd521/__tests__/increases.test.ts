/** The increases of a background that don't fit any more: what stays, what moves and where to */
import { describe, expect, it } from 'vitest';
import type { AbilityScores } from '../types';
import { resolveBuild } from '../choices';
import { validateResolved } from '../validate';
import { makeBuild, ref, srd } from './fixtures';
import { ABILITIES, type Ability } from '../../../srd/vocabulary';
import { increaseOptions, increaseRepair, increaseRoom, increaseShapes, increasesFrom, increasesMisfit, type IncreaseRoom, NO_PICKS, onlyWay, openIncreases, picksFrom } from '../increases';

const base: AbilityScores = { str: 15, dex: 13, con: 14, int: 10, wis: 12, cha: 8 };
/** Room below the limit when no later level raises a score */
const roomOf = (scores: AbilityScores): IncreaseRoom => Object.fromEntries(ABILITIES.map((ability) => [ability, Math.min(2, 20 - scores[ability])])) as Record<Ability, number>;
const room = roomOf(base);
const allowed = ['dex', 'con', 'wis'] as const;

describe('repairing the increases of a background', () => {
  it('moves only the one that does not fit', () => {
    const repair = increaseRepair({ str: 2, con: 1 }, allowed, base, room);
    expect(repair).toEqual({ misfits: [{ ability: 'str', points: 2 }], kept: { con: 1 }, open: [2], whole: false });
    expect(increaseOptions(2, repair.kept, allowed, room)).toEqual(['dex', 'wis']);
    expect(increasesFrom(repair, NO_PICKS, allowed, base, room)).toBeNull();
    expect(increasesFrom(repair, { even: false, abilities: ['wis'] }, allowed, base, room)).toEqual({ con: 1, wis: 2 });
  });

  it('asks twice when both do not fit, the larger first', () => {
    const repair = increaseRepair({ cha: 1, str: 2 }, allowed, base, room);
    expect(repair).toMatchObject({ open: [2, 1], kept: {}, whole: false });
    expect(increasesFrom(repair, { even: false, abilities: ['wis', null] }, allowed, base, room)).toBeNull();
    expect(increasesFrom(repair, { even: false, abilities: ['wis', 'wis'] }, allowed, base, room)).toBeNull();
    expect(increasesFrom(repair, { even: false, abilities: ['wis', 'dex'] }, allowed, base, room)).toEqual({ wis: 2, dex: 1 });
  });

  it('needs no question where one way is left', () => {
    const repair = increaseRepair({ str: 1, dex: 1, con: 1 }, allowed, base, room);
    expect(repair).toMatchObject({ open: [1], kept: { dex: 1, con: 1 }, whole: false });
    expect(onlyWay(repair.open, repair.kept, allowed, room)).toEqual(['wis']);
    expect(increasesFrom(repair, NO_PICKS, allowed, base, room)).toEqual({ dex: 1, con: 1, wis: 1 });
  });

  it('makes the whole choice anew when it is missing or wrongly spread', () => {
    for (const stored of [{}, { dex: 1 }, { dex: 2, con: 2 }]) {
      const repair = increaseRepair(stored, allowed, base, room);
      expect(repair).toMatchObject({ whole: true, kept: {}, open: [] });
      expect(openIncreases(repair, false)).toEqual([2, 1]);
      expect(increasesFrom(repair, { even: true, abilities: [] }, allowed, base, room)).toEqual({ dex: 1, con: 1, wis: 1 });
    }
  });

  it('never raises a score above 20', () => {
    const high = { ...base, wis: 19 };
    const repair = increaseRepair({ str: 2, con: 1 }, allowed, high, roomOf(high));
    expect(onlyWay(repair.open, repair.kept, allowed, roomOf(high))).toEqual(['dex']);
    // The increase itself went over the limit
    expect(increaseRepair({ wis: 2, con: 1 }, allowed, high, roomOf(high)).misfits).toEqual([{ ability: 'wis', points: 2 }]);
    // Nobody can take the open one: everything is chosen again
    expect(increaseRepair({ str: 2, con: 1 }, allowed, { ...high, dex: 19 }, roomOf({ ...high, dex: 19 })).whole).toBe(true);
  });

  it('finds the picks behind a proposal again', () => {
    const repair = increaseRepair({ str: 2, con: 1 }, allowed, base, room);
    expect(picksFrom(repair, { con: 1, wis: 2 })).toEqual({ even: false, abilities: ['wis'] });
    // The sheet changed since: nothing is preselected
    expect(picksFrom(repair, { dex: 2, wis: 1 })).toEqual(NO_PICKS);
    expect(picksFrom(increaseRepair({}, allowed, base, room), { dex: 1, con: 1, wis: 1 }).even).toBe(true);
  });
});

describe('later increases and the limit of 20', () => {
  const ASI = 'class.feature.ability-score-improvement.feat';
  const PICKS = `${ASI}.ability-score-improvement.abilities`;
  /** An Acolyte (Intelligence, Wisdom, Charisma) of level 4 whose level raises Wisdom from 17 */
  const sheet = (patch: Partial<Parameters<typeof makeBuild>[0]> = {}, scores: Partial<AbilityScores> = {}) =>
    resolveBuild(
      makeBuild({
        class: ref('class', 'cleric'),
        level: 4,
        background: ref('background', 'acolyte'),
        abilities: { method: 'manual', base: { str: 10, dex: 10, con: 10, int: 12, wis: 17, cha: 10, ...scores } },
        backgroundBonus: { str: 2, int: 1 },
        choices: { [ASI]: [ref('feat', 'ability-score-improvement')], [PICKS]: ['wis', 'wis'] },
        ...patch,
      }),
      srd,
    );
  const abilities = ['int', 'wis', 'cha'] as const;
  const check = (before: ReturnType<typeof sheet>, after: ReturnType<typeof sheet>) => increasesMisfit(before, after, validateResolved(after, srd));

  it('leaves no point to be lost on a score a later level raises', () => {
    const resolved = sheet();
    expect(resolved.slots.some(({ id, kind }) => id === PICKS && kind === 'ability-increase')).toBe(true);
    const free = increaseRoom(resolved);
    expect(free).toMatchObject({ int: 2, wis: 1, cha: 2 });
    const { base: scores } = resolved.build.abilities!;
    const repair = increaseRepair(resolved.build.backgroundBonus, abilities, scores, free);
    expect(increaseOptions(2, repair.kept, abilities, free)).toEqual(['cha']);
    expect(increasesFrom(repair, { even: false, abilities: ['wis'] }, abilities, scores, free)).toEqual({ int: 1, cha: 2 });
    expect(increaseRoom(sheet({}, { wis: 18 })).wis).toBe(0);
  });

  it('knows the shapes that are left, down to none', () => {
    expect(increaseShapes(abilities, increaseRoom(sheet()))).toEqual({ split: true, even: true });
    expect(increaseShapes(abilities, increaseRoom(sheet({}, { int: 19, cha: 19 })))).toEqual({ split: false, even: true });
    expect(increaseShapes(abilities, increaseRoom(sheet({}, { wis: 18, cha: 19, int: 19 })))).toEqual({ split: false, even: false });
  });

  it('refuses what no longer fits the sheet', () => {
    const proposed = { int: 1, cha: 2 };
    expect(check(sheet(), sheet({ backgroundBonus: proposed }))).toBe(false);
    // Another background since
    expect(check(sheet({ background: ref('background', 'soldier'), backgroundBonus: { str: 2, con: 1 } }), sheet({ background: ref('background', 'soldier'), backgroundBonus: proposed }))).toBe(true);
    // A later level would go over the limit
    expect(check(sheet(), sheet({ backgroundBonus: { wis: 2, int: 1 } }))).toBe(true);
    // It went over the limit before: no fault of the proposal
    expect(check(sheet({}, { wis: 19 }), sheet({ backgroundBonus: proposed }, { wis: 19 }))).toBe(false);
  });
});
