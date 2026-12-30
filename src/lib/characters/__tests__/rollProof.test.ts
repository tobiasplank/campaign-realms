/** Which rolled hit points and ability scores the dice stream shows (rollProof.ts) */
import { describe, expect, it } from 'vitest';
import { resolveBuild } from '../../rules/srd521/choices';
import { createRulesContent } from '../../rules/srd521/content';
import { fighterBuild, loadSrdSources } from '../../rules/srd521/__tests__/fixtures';
import { hasRolls, rollIssues, type StreamedRoll } from '../rollProof';

const content = createRulesContent(loadSrdSources());
/** A Fighter (d10) whose levels after the first were rolled */
const rolled = (...rolls: number[]) => resolveBuild({ ...fighterBuild(), level: rolls.length + 1, hitPoints: { method: 'rolled', rolls } }, content);
const starting = (...values: number[]): StreamedRoll => ({ occasion: { kind: 'starting-hit-points', level: values.length + 1 }, formula: `${values.length}d10`, groups: [values] });
const single = (level: number, value: number, formula = '1d10'): StreamedRoll => ({ occasion: { kind: 'hit-points', level }, formula, groups: [[value]] });
const TYPED = { abilityMethods: ['manual'] as const };
const levels = (of: ReturnType<typeof rolled>, ...rolls: StreamedRoll[]) => rollIssues(of, rolls, { abilityMethods: [...TYPED.abilityMethods] }).map((issue) => issue.params?.level);

describe('rolled hit points', () => {
  it('need a roll of their level, unless they are no better than the fixed value', () => {
    expect(levels(rolled(10, 6, 9))).toEqual([2, 4]);
    expect(levels(rolled(10, 6, 9), starting(10, 6, 9))).toEqual([]);
    expect(levels(rolled(10, 6, 9), starting(10, 6), single(4, 9))).toEqual([]);
    expect(levels(rolled(10, 6, 9), single(4, 9))).toEqual([2]);
    expect(levels(rolled(10), single(3, 10), single(2, 9), single(2, 10, '1d12'))).toEqual([2]);
  });

  it('never put the best results of several rolls together', () => {
    expect(levels(rolled(10, 10), starting(10, 1), starting(1, 10))).toEqual([3]);
  });
});

describe('what an unproven roll means', () => {
  it('is a hint where values may be typed in, and an error where they may not', () => {
    expect(rollIssues(rolled(10), [], { abilityMethods: ['rolled', 'manual'] })).toMatchObject([{ severity: 'warning', code: 'hit-points.roll-unproven' }]);
    expect(rollIssues(rolled(10), [], { abilityMethods: ['rolled'] })).toMatchObject([{ severity: 'error', code: 'hit-points.roll-unproven' }]);
  });

  it('asks nothing of characters without rolls', () => {
    expect(hasRolls(fighterBuild())).toBe(false);
    expect(hasRolls(rolled(3).build)).toBe(true);
  });
});
