/** The increases of a background that don't fit any more: what stays, what moves and where to */
import { describe, expect, it } from 'vitest';
import type { AbilityScores } from '../types';
import { increaseOptions, increaseRepair, increasesFrom, NO_PICKS, onlyWay, openIncreases, picksFrom } from '../increases';

const base: AbilityScores = { str: 15, dex: 13, con: 14, int: 10, wis: 12, cha: 8 };
const allowed = ['dex', 'con', 'wis'] as const;

describe('repairing the increases of a background', () => {
  it('moves only the one that does not fit', () => {
    const repair = increaseRepair({ str: 2, con: 1 }, allowed, base);
    expect(repair).toEqual({ misfits: [{ ability: 'str', points: 2 }], kept: { con: 1 }, open: [2], whole: false });
    expect(increaseOptions(2, repair.kept, allowed, base)).toEqual(['dex', 'wis']);
    expect(increasesFrom(repair, NO_PICKS, allowed, base)).toBeNull();
    expect(increasesFrom(repair, { even: false, abilities: ['wis'] }, allowed, base)).toEqual({ con: 1, wis: 2 });
  });

  it('asks twice when both do not fit, the larger first', () => {
    const repair = increaseRepair({ cha: 1, str: 2 }, allowed, base);
    expect(repair).toMatchObject({ open: [2, 1], kept: {}, whole: false });
    expect(increasesFrom(repair, { even: false, abilities: ['wis', null] }, allowed, base)).toBeNull();
    expect(increasesFrom(repair, { even: false, abilities: ['wis', 'wis'] }, allowed, base)).toBeNull();
    expect(increasesFrom(repair, { even: false, abilities: ['wis', 'dex'] }, allowed, base)).toEqual({ wis: 2, dex: 1 });
  });

  it('needs no question where one way is left', () => {
    const repair = increaseRepair({ str: 1, dex: 1, con: 1 }, allowed, base);
    expect(repair).toMatchObject({ open: [1], kept: { dex: 1, con: 1 }, whole: false });
    expect(onlyWay(repair.open, repair.kept, allowed, base)).toEqual(['wis']);
    expect(increasesFrom(repair, NO_PICKS, allowed, base)).toEqual({ dex: 1, con: 1, wis: 1 });
  });

  it('makes the whole choice anew when it is missing or wrongly spread', () => {
    for (const stored of [{}, { dex: 1 }, { dex: 2, con: 2 }]) {
      const repair = increaseRepair(stored, allowed, base);
      expect(repair).toMatchObject({ whole: true, kept: {}, open: [] });
      expect(openIncreases(repair, false)).toEqual([2, 1]);
      expect(increasesFrom(repair, { even: true, abilities: [] }, allowed, base)).toEqual({ dex: 1, con: 1, wis: 1 });
    }
  });

  it('never raises a score above 20', () => {
    const high = { ...base, wis: 19 };
    const repair = increaseRepair({ str: 2, con: 1 }, allowed, high);
    expect(onlyWay(repair.open, repair.kept, allowed, high)).toEqual(['dex']);
    // The increase itself went over the limit
    expect(increaseRepair({ wis: 2, con: 1 }, allowed, high).misfits).toEqual([{ ability: 'wis', points: 2 }]);
    // Nobody can take the open one: everything is chosen again
    expect(increaseRepair({ str: 2, con: 1 }, allowed, { ...high, dex: 19 }).whole).toBe(true);
  });

  it('finds the picks behind a proposal again', () => {
    const repair = increaseRepair({ str: 2, con: 1 }, allowed, base);
    expect(picksFrom(repair, { con: 1, wis: 2 })).toEqual({ even: false, abilities: ['wis'] });
    // The sheet changed since: nothing is preselected
    expect(picksFrom(repair, { dex: 2, wis: 1 })).toEqual(NO_PICKS);
    expect(picksFrom(increaseRepair({}, allowed, base), { dex: 1, con: 1, wis: 1 }).even).toBe(true);
  });
});
