import { describe, expect, it } from 'vitest';
import { ABILITIES } from '../../../srd/schema.ts';
import { abilityMethodFor, abilityModifier, pointBuyCost, rolledScore, STANDARD_ARRAY } from '../abilities.ts';
import { validateCharacterBuild } from '../validate.ts';
import type { AbilityScores, CharacterBuild, Issue } from '../types.ts';
import { makeBuild, ref, srd } from './fixtures.ts';

const codes = (issues: Issue[], prefix: string) => issues.filter((i) => i.code.startsWith(prefix)).map((i) => i.code);

/** SRD 5.2.1 "Standard Array by Class" (Character Creation chapter) */
const STANDARD_ARRAY_BY_CLASS: Record<string, [number, number, number, number, number, number]> = {
  barbarian: [15, 13, 14, 10, 12, 8],
  bard: [8, 14, 12, 13, 10, 15],
  cleric: [14, 8, 13, 10, 15, 12],
  druid: [8, 12, 14, 13, 15, 10],
  fighter: [15, 14, 13, 8, 10, 12],
  monk: [12, 15, 13, 10, 14, 8],
  paladin: [15, 10, 13, 8, 12, 14],
  ranger: [12, 15, 13, 8, 14, 10],
  rogue: [12, 15, 13, 14, 10, 8],
  sorcerer: [10, 13, 14, 8, 12, 15],
  warlock: [8, 14, 13, 12, 10, 15],
  wizard: [8, 12, 13, 15, 14, 10],
};

const scores = (values: readonly number[]) => Object.fromEntries(ABILITIES.map((a, i) => [a, values[i]])) as AbilityScores;

describe('ability scores', () => {
  it('computes modifiers', () => {
    expect([1, 3, 8, 9, 10, 11, 12, 15, 20, 30].map(abilityModifier)).toEqual([-5, -4, -1, -1, 0, 0, 1, 2, 5, 10]);
  });

  it.each(Object.entries(STANDARD_ARRAY_BY_CLASS))('imports the standard array of the %s and accepts it', (slug, values) => {
    const entry = srd.get('class', slug)!;
    expect(ABILITIES.map((a) => entry.data.standardArray[a])).toEqual(values);
    const build = makeBuild({ class: entry.ref, abilities: { method: 'standard-array', base: scores(values) } });
    expect(codes(validateCharacterBuild(build, srd), 'abilities.')).toEqual([]);
  });

  it('rejects scores that are not the standard array', () => {
    const build = makeBuild({ abilities: { method: 'standard-array', base: scores([15, 15, 13, 12, 10, 8]) } });
    expect(codes(validateCharacterBuild(build, srd), 'abilities.')).toEqual(['abilities.not-standard-array']);
  });

  it('prices point buy', () => {
    expect(pointBuyCost(scores([8, 8, 8, 8, 8, 8]))).toBe(0);
    expect(pointBuyCost(scores([15, 15, 15, 8, 8, 8]))).toBe(27);
    expect(pointBuyCost(scores([15, 14, 13, 12, 10, 8]))).toBe(27);
    expect(pointBuyCost(scores([16, 8, 8, 8, 8, 8]))).toBeNull();
    expect(pointBuyCost(scores([7, 8, 8, 8, 8, 8]))).toBeNull();
  });

  it('takes manually entered scores with a note for the DM', () => {
    const build = makeBuild({ abilities: { method: 'manual', base: scores([18, 7, 16, 9, 13, 11]) } });
    const issues = validateCharacterBuild(build, srd).filter((issue) => issue.code.startsWith('abilities.'));
    expect(issues).toEqual([{ severity: 'warning', code: 'abilities.manual', path: 'abilities' }]);
  });

  it('checks the point buy budget and range', () => {
    const check = (values: number[]) =>
      codes(validateCharacterBuild(makeBuild({ abilities: { method: 'point-buy', base: scores(values) } }), srd), 'abilities.');
    expect(check([15, 15, 15, 8, 8, 8])).toEqual([]);
    expect(check([15, 15, 15, 15, 8, 8])).toEqual(['abilities.point-buy-over-budget']);
    expect(check([18, 8, 8, 8, 8, 8])).toEqual(['abilities.point-buy-range']);
    expect(check([10, 10, 10, 10, 10, 10])).toEqual(['abilities.point-buy-unspent']);
  });

  it('drops the lowest of four d6', () => {
    expect(rolledScore([6, 6, 6, 1])).toBe(18);
    expect(rolledScore([1, 1, 1, 1])).toBe(3);
    expect(rolledScore([3, 4, 5, 2])).toBe(12);
    expect(rolledScore([7, 1, 1, 1])).toBeNull();
    expect(rolledScore([6, 6, 6])).toBeNull();
  });

  it('checks rolled scores against the rolls', () => {
    const rolls = [[6, 6, 6, 1], [5, 5, 4, 1], [4, 4, 4, 4], [3, 3, 3, 3], [2, 2, 2, 6], [1, 1, 1, 1]];
    const check = (values: number[], r = rolls) =>
      codes(validateCharacterBuild(makeBuild({ abilities: { method: 'rolled', base: scores(values), rolls: r } }), srd), 'abilities.');
    expect(check([18, 14, 12, 9, 10, 3])).toEqual([]);
    expect(check([18, 14, 12, 9, 10, 4])).toEqual(['abilities.rolls-mismatch']);
    expect(check([18, 14, 12, 9, 10, 3], rolls.slice(0, 5))).toEqual(['abilities.rolls-invalid']);
    expect(STANDARD_ARRAY).toHaveLength(6);
  });

  describe('background increase', () => {
    const base = { method: 'standard-array' as const, base: scores([15, 14, 13, 12, 10, 8]) };
    const check = (backgroundBonus: Record<string, number>, abilities: CharacterBuild['abilities'] = base) =>
      codes(validateCharacterBuild(makeBuild({ background: ref('background', 'soldier'), abilities, backgroundBonus }), srd), 'background-bonus.').concat(
        codes(validateCharacterBuild(makeBuild({ background: ref('background', 'soldier'), abilities, backgroundBonus }), srd), 'abilities.above'),
      );

    it('allows +2/+1 and +1/+1/+1 on the listed abilities', () => {
      expect(check({ str: 2, con: 1 })).toEqual([]);
      expect(check({ str: 1, dex: 1, con: 1 })).toEqual([]);
    });

    it('rejects other distributions and abilities', () => {
      expect(check({ str: 2, dex: 2 })).toEqual(['background-bonus.invalid-distribution']);
      expect(check({ str: 2 })).toEqual(['background-bonus.invalid-distribution']);
      expect(check({ int: 2, str: 1 })).toEqual(['background-bonus.ability-not-allowed']);
      expect(check({})).toEqual(['background-bonus.missing']);
    });

    it('caps scores at 20', () => {
      const rolled = {
        method: 'rolled' as const,
        base: scores([18, 18, 3, 3, 3, 3]),
        rolls: [[6, 6, 6, 1], [6, 6, 6, 1], [1, 1, 1, 1], [1, 1, 1, 1], [1, 1, 1, 1], [1, 1, 1, 1]],
      };
      expect(check({ str: 2, dex: 1 }, rolled)).toEqual([]);
      const higher = { ...rolled, base: scores([18, 18, 3, 3, 3, 3]) };
      expect(check({ str: 1, dex: 1, con: 1 }, higher)).toEqual([]);
      // 19 can't be rolled, so a base above 18 only comes from a manipulated build
      const manipulated = { method: 'point-buy' as const, base: scores([19, 8, 8, 8, 8, 8]) };
      expect(check({ str: 2, dex: 1 }, manipulated)).toEqual(['abilities.above-maximum']);
    });
  });
});

describe('abilityMethodFor', () => {
  const scores = (str: number, dex: number, con: number, int: number, wis: number, cha: number): AbilityScores => ({ str, dex, con, int, wis, cha });
  it('names the standard array in any order', () => {
    expect(abilityMethodFor(scores(8, 10, 12, 13, 14, 15))).toBe('standard-array');
  });
  it('names a point buy within the 27 points', () => {
    expect(abilityMethodFor(scores(15, 15, 15, 8, 8, 8))).toBe('point-buy');
    expect(abilityMethodFor(scores(13, 13, 13, 12, 12, 12))).toBe('point-buy');
  });
  it('falls back to manual entry', () => {
    expect(abilityMethodFor(scores(18, 16, 14, 10, 10, 8))).toBe('manual');
    expect(abilityMethodFor(scores(15, 15, 15, 15, 8, 8))).toBe('manual');
  });
});
