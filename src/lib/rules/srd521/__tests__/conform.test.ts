import { describe, expect, it } from 'vitest';
import { conformBuild, hasRuleConflicts, rankedScores, type ConformRules } from '../conform.ts';
import { isLevelOrderConsistent } from '../levelOrder.ts';
import { validateCharacterBuild } from '../validate.ts';
import type { CharacterBuild } from '../types.ts';
import { fighterBuild, ref, srd } from './fixtures.ts';

const fighter = ref('class', 'fighter');
const wizard = ref('class', 'wizard');
const open: ConformRules = { abilityMethods: ['standard-array', 'point-buy', 'rolled'], multiclass: true, homebrew: true, maxLevel: null };

function fighterAt(level: number, patch: Partial<CharacterBuild> = {}): CharacterBuild {
  return { ...fighterBuild(), level, abilities: { method: 'standard-array', base: { str: 15, dex: 10, con: 13, int: 14, wis: 8, cha: 12 } }, ...patch };
}

describe('rules alignment', () => {
  it('leaves a character that follows the rules unchanged', () => {
    const build = fighterAt(3);
    const result = conformBuild(build, undefined, srd, open);
    expect(result.conflicts).toEqual([]);
    expect(result.build).toBe(build);
    expect(hasRuleConflicts(build, open)).toBe(false);
    expect(hasRuleConflicts(build, { ...open, maxLevel: 2 })).toBe(true);
  });

  it('keeps the ranking of the old scores', () => {
    expect(rankedScores({ str: 17, dex: 9, con: 16, int: 8, wis: 12, cha: 10 }, [15, 14, 13, 12, 10, 8])).toEqual({ str: 15, dex: 10, con: 14, int: 8, wis: 13, cha: 12 });
  });

  it('replaces a method the campaign does not allow', () => {
    const rolled = fighterAt(1, { abilities: { method: 'rolled', base: { str: 17, dex: 9, con: 16, int: 8, wis: 12, cha: 10 }, rolls: [[6, 6, 5, 1], [3, 3, 3, 1], [6, 5, 5, 2], [2, 3, 3, 1], [4, 4, 4, 1], [4, 3, 3, 1]] } });
    const rules = { ...open, abilityMethods: ['standard-array', 'point-buy'] as const };
    const suggested = conformBuild(rolled, undefined, srd, { ...rules, abilityMethods: [...rules.abilityMethods] });
    expect(suggested.conflicts).toEqual([{ kind: 'abilities', from: 'rolled', methods: ['standard-array', 'point-buy'], chosen: 'standard-array', needsRolls: false }]);
    expect(suggested.build.abilities).toEqual({ method: 'standard-array', base: { str: 15, dex: 10, con: 14, int: 8, wis: 13, cha: 12 } });
    const pointBuy = conformBuild(rolled, undefined, srd, { ...open, abilityMethods: ['point-buy'] });
    expect(validateCharacterBuild(pointBuy.build, srd).filter((issue) => issue.code.startsWith('abilities'))).toEqual([]);
  });

  it('keeps the old scores when the campaign allows manual entry', () => {
    const base = { str: 17, dex: 9, con: 16, int: 8, wis: 12, cha: 10 };
    const rolled = fighterAt(1, { abilities: { method: 'rolled', base, rolls: [[6, 6, 5, 1], [3, 3, 3, 1], [6, 5, 5, 2], [2, 3, 3, 1], [4, 4, 4, 1], [4, 3, 3, 1]] } });
    const result = conformBuild(rolled, undefined, srd, { ...open, abilityMethods: ['manual'] });
    expect(result.ready).toBe(true);
    expect(result.build.abilities).toEqual({ method: 'manual', base });
  });

  it('waits for rolls when only rolling is allowed', () => {
    const rules: ConformRules = { ...open, abilityMethods: ['rolled'] };
    const pending = conformBuild(fighterAt(1), undefined, srd, rules);
    expect(pending.ready).toBe(false);
    const rolls = [[6, 6, 6, 1], [5, 5, 5, 1], [4, 4, 4, 1], [3, 3, 3, 1], [2, 2, 2, 1], [6, 5, 4, 3]];
    const done = conformBuild(fighterAt(1), undefined, srd, rules, { abilityMethod: 'rolled', rolls });
    expect(done.ready).toBe(true);
    expect(done.build.abilities?.base).toEqual({ str: 18, dex: 9, con: 15, int: 15, wis: 6, cha: 12 });
  });

  it('puts all levels into one class without multiclassing', () => {
    const build = fighterAt(3, { multiclass: [{ class: wizard, level: 1 }], levelOrder: [fighter, wizard], hitPoints: { method: 'rolled', rolls: [7, 5] } });
    const result = conformBuild(build, undefined, srd, { ...open, multiclass: false });
    expect(result.conflicts[0]).toEqual({ kind: 'multiclass', classes: [fighter, wizard], chosen: fighter });
    expect(result.build.class).toBe(fighter);
    expect(result.build.multiclass).toBeUndefined();
    expect(result.build.level).toBe(3);
    // The wizard level's roll (d6) becomes the fixed value of a d10
    expect(result.build.hitPoints.rolls).toEqual([7, 6]);
    expect(Object.keys(result.build.choices).some((id) => id.startsWith('mc.'))).toBe(false);
  });

  it('lowers the level, latest levels first or from a chosen class', () => {
    const build = fighterAt(4, { multiclass: [{ class: wizard, level: 2 }], levelOrder: [wizard, fighter, wizard], hitPoints: { method: 'rolled', rolls: [4, 9, 3] } });
    const latest = conformBuild(build, undefined, srd, { ...open, maxLevel: 3 });
    expect(latest.build.level).toBe(3);
    expect(latest.build.multiclass).toEqual([{ class: wizard, level: 1 }]);
    expect(latest.build.levelOrder).toEqual([wizard, fighter]);
    expect(latest.build.hitPoints.rolls).toEqual([4, 9]);
    expect(isLevelOrderConsistent(latest.build)).toBe(true);
    const fromFighter = conformBuild(build, undefined, srd, { ...open, maxLevel: 3 }, { lowerFrom: fighter });
    expect(fromFighter.build.multiclass).toEqual([{ class: wizard, level: 2 }]);
    expect(fromFighter.build.levelOrder).toEqual([wizard, wizard]);
    expect(fromFighter.build.hitPoints.rolls).toEqual([4, 3]);
    const first = conformBuild(build, undefined, srd, { ...open, maxLevel: 1 });
    expect([first.build.level, first.build.multiclass, first.build.hitPoints.rolls]).toEqual([1, undefined, []]);
  });

  it('leaves a lowered character without picks its level no longer allows', () => {
    const build = fighterAt(3, { choices: { ...fighterBuild().choices, 'class.subclass': [ref('subclass', 'champion')] } });
    const result = conformBuild(build, undefined, srd, { ...open, maxLevel: 1 });
    expect(result.build.choices['class.subclass']).toBeUndefined();
    const issues = validateCharacterBuild(result.build, srd, { maxStartingLevel: 1 });
    expect(issues.filter((issue) => issue.severity === 'error')).toEqual([]);
  });

  it('reduces campaign content when the campaign allows none', () => {
    const build = fighterAt(1, { choices: { ...fighterBuild().choices, 'class.feature.fighting-style.feat': ['campaign:01a24ceb-6fa3-7356-aa97-f565e9dd2f37@2'] } });
    const result = conformBuild(build, {}, srd, { ...open, homebrew: false });
    expect(result.conflicts).toContainEqual({ kind: 'homebrew' });
    expect(result.build.choices['class.feature.fighting-style.feat'][0]).toMatch(/^former:/);
  });
});
