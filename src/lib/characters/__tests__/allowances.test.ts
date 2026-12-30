/** What a DM role allows on a sheet holds for exactly what stood there */
import { describe, expect, it } from 'vitest';
import { makeBuild, ref, srd } from '../../rules/srd521/__tests__/fixtures';
import { resolveBuild } from '../../rules/srd521/choices';
import { characterProblems } from '../../rules/srd521/problems';
import type { CharacterBuild, Issue } from '../../rules/srd521/types';
import { isComplete, validateResolved } from '../../rules/srd521/validate';
import { allowanceOf, ALLOWANCES_MAX, parseSheetAllowance, splitProblems, withAllowance, withoutAllowed, type Allowance } from '../allowances';

// SRD: the Acolyte raises Intelligence, Wisdom or Charisma, the Criminal Dexterity, Constitution or Intelligence
const sheet = (patch: Partial<CharacterBuild> = {}) => makeBuild({ background: ref('background', 'acolyte'), backgroundBonus: { str: 2, wis: 1 }, ...patch });
const check = (build: CharacterBuild) => {
  const resolved = resolveBuild(build, srd);
  const issues = validateResolved(resolved, srd);
  return { resolved, issues, problems: characterProblems(resolved, issues, srd) };
};
const increases = (build: CharacterBuild, points: readonly Allowance[]) => {
  const { problems, issues, resolved } = check(build);
  const split = splitProblems(problems.filter(({ issue }) => issue.path === 'backgroundBonus'), issues, resolved, points);
  return { open: split.open.length, allowed: split.allowed.length };
};
const allowIncreases = (build: CharacterBuild) => {
  const { problems, issues, resolved } = check(build);
  const problem = problems.find(({ issue }) => issue.path === 'backgroundBonus');
  if (!problem) throw new Error('nothing to allow');
  return allowanceOf(problem.issue, issues, resolved);
};

describe('allowed points of a sheet', () => {
  const point = allowIncreases(sheet());

  it('covers the background with this increase, whatever else changes', () => {
    expect(increases(sheet(), [])).toEqual({ open: 1, allowed: 0 });
    expect(increases(sheet(), [point])).toEqual({ open: 0, allowed: 1 });
    expect(increases(sheet({ level: 3 }), [point])).toEqual({ open: 0, allowed: 1 });
  });

  it('is open again once the increase or the background changes', () => {
    expect(increases(sheet({ backgroundBonus: { dex: 2, wis: 1 } }), [point])).toEqual({ open: 1, allowed: 0 });
    expect(increases(sheet({ backgroundBonus: { str: 2, int: 1 } }), [point])).toEqual({ open: 1, allowed: 0 });
    expect(increases(sheet({ background: ref('background', 'criminal') }), [point])).toEqual({ open: 1, allowed: 0 });
  });

  it('is no reason to stop a wizard, while other points still are', () => {
    const { issues, resolved } = check(sheet());
    const left = withoutAllowed(issues, resolved, [point]);
    expect(left.some(({ path }) => path === 'backgroundBonus')).toBe(false);
    expect(withoutAllowed(issues, resolved, [])).toEqual(issues);
    expect(isComplete(withoutAllowed([...issues, { severity: 'error', code: 'level.out-of-range', path: 'level' }], resolved, [point]))).toBe(false);
  });

  it('covers a level that is too high, by the starting level as by what was earned', () => {
    const { resolved } = check(sheet({ level: 3 }));
    const [atStart, earned, more]: Issue[] = [
      { severity: 'error', code: 'level.not-allowed', path: 'level', params: { max: 1 } },
      { severity: 'error', code: 'level.not-earned', path: 'level', params: { earned: 1 } },
      { severity: 'error', code: 'level.not-earned', path: 'level', params: { earned: 2 } },
    ];
    const level = allowanceOf(atStart, [atStart], resolved);
    for (const issue of [earned, more]) expect(withoutAllowed([issue], resolved, [level])).toEqual([]);
    expect(withoutAllowed([earned], check(sheet({ level: 4 })).resolved, [level])).toEqual([earned]);
  });

  it('counts several faults of one increase as one point', () => {
    expect(increases(sheet({ backgroundBonus: { str: 2, dex: 2 } }), [])).toEqual({ open: 1, allowed: 0 });
  });

  it('replaces the point of the same place and takes it back', () => {
    const other = allowIncreases(sheet({ backgroundBonus: { dex: 2, wis: 1 } }));
    expect(withAllowance([point], other, true)).toEqual([other]);
    expect(withAllowance([other], other, false)).toEqual([]);
    const many = Array.from({ length: ALLOWANCES_MAX }, (_, index) => ({ key: `k${index}`, print: 'p' }));
    expect(withAllowance(many, point, true)).toHaveLength(ALLOWANCES_MAX);
  });
});

describe('stored allowances', () => {
  const point = { key: 'backgroundBonus', print: '[]' };

  it('reads what it wrote', () => {
    expect(parseSheetAllowance({ v: 1, points: [point] })).toEqual({ v: 1, points: [point] });
  });

  it.each([
    ['another version', { v: 2, points: [] }],
    ['unknown keys', { v: 1, points: [], by: 'someone' }],
    ['unknown keys of a point', { v: 1, points: [{ ...point, note: '' }] }],
    ['a point twice', { v: 1, points: [point, point] }],
    ['too many points', { v: 1, points: Array.from({ length: ALLOWANCES_MAX + 1 }, (_, index) => ({ key: `k${index}`, print: 'p' })) }],
    ['a text that is too long', { v: 1, points: [{ key: 'k'.repeat(301), print: '' }] }],
    ['no list', { v: 1, points: null }],
  ])('refuses %s', (_, value) => {
    expect(parseSheetAllowance(value)).toBeNull();
  });
});
