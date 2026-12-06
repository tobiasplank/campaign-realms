import { describe, expect, it } from 'vitest';
import {
  addClassLevel,
  earnedLevel,
  levelForXp,
  levelUpAvailable,
  levelUpChanges,
  levelUpClassChoices,
  xpForLevel,
  xpProgress,
  XP_THRESHOLDS,
} from '../advancement.ts';
import { resolveBuild } from '../choices.ts';
import { deriveCharacterSheet } from '../derive.ts';
import { laterLevelDice } from '../hitPoints.ts';
import { defaultLevelOrder, isLevelOrderConsistent, levelOrderOf } from '../levelOrder.ts';
import { parseCharacterBuild } from '../parse.ts';
import { validateCharacterBuild } from '../validate.ts';
import type { CharacterBuild, Issue } from '../types.ts';
import { fighterBuild, ref, srd } from './fixtures.ts';

const summary = (issues: Issue[]) => issues.map((i) => `${i.severity}:${i.code}@${i.path}`);
const fighter = ref('class', 'fighter');
const wizard = ref('class', 'wizard');

/** Fighter with Strength 15 and Intelligence 14 (both multiclass prerequisites met) */
function fighterAt(level: number, patch: Partial<CharacterBuild> = {}): CharacterBuild {
  const base = fighterBuild();
  return { ...base, level, abilities: { method: 'standard-array', base: { str: 15, dex: 10, con: 13, int: 14, wis: 8, cha: 12 } }, ...patch };
}

describe('experience points', () => {
  it('follows the Character Advancement table', () => {
    expect(XP_THRESHOLDS).toHaveLength(20);
    expect(levelForXp(0)).toBe(1);
    expect(levelForXp(299)).toBe(1);
    expect(levelForXp(300)).toBe(2);
    expect(levelForXp(2700)).toBe(4);
    expect(levelForXp(6499)).toBe(4);
    expect(levelForXp(355000)).toBe(20);
    expect(levelForXp(10_000_000)).toBe(20);
    for (let level = 1; level <= 20; level++) expect(levelForXp(xpForLevel(level))).toBe(level);
  });

  it('reports the progress toward the next level', () => {
    expect(xpProgress(2450)).toEqual({ level: 3, floor: 900, next: 2700, ratio: (2450 - 900) / 1800 });
    expect(xpProgress(400000)).toMatchObject({ level: 20, next: null, ratio: 1 });
    expect(xpProgress(-5)).toMatchObject({ level: 1, ratio: 0 });
  });
});

describe('earned level', () => {
  it('depends on the kind of advancement', () => {
    expect(earnedLevel({ advancement: 'free' })).toBe(20);
    expect(earnedLevel({ advancement: 'xp', xp: 6500 })).toBe(5);
    expect(earnedLevel({ advancement: 'milestone', grantedLevel: 4 })).toBe(4);
    expect(earnedLevel({ advancement: 'milestone' })).toBe(1);
  });

  it('never drops below the level the character started or joined with', () => {
    expect(earnedLevel({ advancement: 'xp', xp: 0, floor: 3 })).toBe(3);
    expect(earnedLevel({ advancement: 'milestone', grantedLevel: 2, floor: 3 })).toBe(3);
  });

  it('offers a level up only below the earned level and level 20', () => {
    expect(levelUpAvailable(fighterAt(3), 4)).toBe(true);
    expect(levelUpAvailable(fighterAt(4), 4)).toBe(false);
    expect(levelUpAvailable(fighterAt(20), 20)).toBe(false);
  });
});

describe('adding a class level', () => {
  it('raises the first class and records the order', () => {
    const next = addClassLevel(fighterAt(1), fighter)!;
    expect(next.level).toBe(2);
    expect(next.multiclass).toBeUndefined();
    expect(next.levelOrder).toEqual([fighter]);
    expect(isLevelOrderConsistent(next)).toBe(true);
  });

  it('adds and raises further classes in the order taken', () => {
    let build = addClassLevel(fighterAt(1), wizard)!;
    expect(build.multiclass).toEqual([{ class: wizard, level: 1 }]);
    build = addClassLevel(build, fighter)!;
    build = addClassLevel(build, wizard)!;
    expect(build.level).toBe(4);
    expect(build.multiclass).toEqual([{ class: wizard, level: 2 }]);
    expect(build.levelOrder).toEqual([wizard, fighter, wizard]);
    expect(isLevelOrderConsistent(build)).toBe(true);
    expect(addClassLevel(fighterAt(20), fighter)).toBeNull();
  });

  it('lists the own classes, and every class with multiclassing', () => {
    const build = fighterAt(3, { multiclass: [{ class: wizard, level: 1 }] });
    expect(levelUpClassChoices(build, srd, false)).toEqual([fighter, wizard]);
    const all = levelUpClassChoices(build, srd, true);
    expect(all.slice(0, 2)).toEqual([fighter, wizard]);
    expect(all).toContain(ref('class', 'rogue'));
    expect(new Set(all).size).toBe(all.length);
  });
});

describe('order of levels', () => {
  it('stands for the first class, then the further classes, when missing', () => {
    expect(defaultLevelOrder(fighterAt(5, { multiclass: [{ class: wizard, level: 2 }] }))).toEqual([fighter, fighter, wizard, wizard]);
  });

  it('gives rolled hit points to the class that gained the level', () => {
    // Fighter 1, Wizard 2, Fighter 3: d6 for level 2, d10 for level 3
    const build = fighterAt(3, {
      multiclass: [{ class: wizard, level: 1 }],
      levelOrder: [wizard, fighter],
      hitPoints: { method: 'rolled', rolls: [6, 10] },
    });
    expect(laterLevelDice(resolveBuild(build, srd))).toEqual([6, 10]);
    expect(summary(validateCharacterBuild(build, srd)).filter((line) => line.includes('hit-points'))).toEqual([]);
    // Without the order the rolls would belong to d10, d6: 10 is too high for the wizard's d6
    const unordered = { ...build, levelOrder: undefined };
    expect(laterLevelDice(resolveBuild(unordered, srd))).toEqual([10, 6]);
    expect(summary(validateCharacterBuild(unordered, srd))).toContain('error:hit-points.roll-invalid@hitPoints.rolls.1');
  });

  it('falls back to the default order and warns when the order does not match', () => {
    const build = fighterAt(3, { levelOrder: [fighter, wizard] });
    expect(isLevelOrderConsistent(build)).toBe(false);
    expect(levelOrderOf(build)).toEqual([fighter, fighter]);
    expect(summary(validateCharacterBuild(build, srd))).toContain('warning:level.order-mismatch@level');
  });

  it('parses the order and rejects other values', () => {
    const build = addClassLevel(fighterAt(1), fighter)!;
    expect(parseCharacterBuild(JSON.parse(JSON.stringify(build)))?.levelOrder).toEqual([fighter]);
    expect(parseCharacterBuild({ ...build, levelOrder: [] })).toBeNull();
    expect(parseCharacterBuild({ ...build, levelOrder: ['not a ref'] })).toBeNull();
    expect(parseCharacterBuild({ ...build, levelOrder: [ref('spell', 'light')] })).toBeNull();
  });
});

describe('earned level in validation', () => {
  it('replaces the starting level once set', () => {
    const build = fighterAt(4);
    expect(summary(validateCharacterBuild(build, srd, { maxStartingLevel: 1 }))).toContain('error:level.not-allowed@level');
    const issues = validateCharacterBuild(build, srd, { maxStartingLevel: 1, maxLevel: 4 });
    expect(summary(issues).some((line) => line.includes('level.not-'))).toBe(false);
    expect(validateCharacterBuild(build, srd, { maxLevel: 3 })).toContainEqual({ severity: 'error', code: 'level.not-earned', path: 'level', params: { earned: 3 } });
  });
});

describe('what a level brings', () => {
  it('opens the subclass on fighter level 3', () => {
    const before = fighterAt(2);
    const changes = levelUpChanges(srd, before, addClassLevel(before, fighter)!);
    expect(changes.slots.map((entry) => entry.slot.id)).toContain('class.subclass');
    expect(changes.values).toContainEqual({ kind: 'max-hp', before: deriveCharacterSheet(before, srd).hitPoints.max, after: deriveCharacterSheet(addClassLevel(before, fighter)!, srd).hitPoints.max });
    expect(changes.values.some((value) => value.kind === 'proficiency-bonus')).toBe(false);
  });

  it('brings the Ability Score Improvement on level 4 and a higher proficiency bonus on level 5', () => {
    const third = fighterAt(3, { choices: { ...fighterBuild().choices, 'class.subclass': [ref('subclass', 'champion')] } });
    const fourth = addClassLevel(third, fighter)!;
    const atFour = levelUpChanges(srd, third, fourth);
    expect(atFour.slots.some((entry) => entry.slot.id.startsWith('class.feature.ability-score-improvement') && entry.isNew)).toBe(true);
    expect(atFour.features.some((feature) => feature.key === 'ability-score-improvement')).toBe(true);
    const atFive = levelUpChanges(srd, fourth, addClassLevel(fourth, fighter)!);
    expect(atFive.values).toContainEqual({ kind: 'proficiency-bonus', before: 2, after: 3 });
  });

  it('opens the class choices of a new further class and its spell slots', () => {
    const before = fighterAt(3, { choices: { ...fighterBuild().choices, 'class.subclass': [ref('subclass', 'champion')] } });
    const changes = levelUpChanges(srd, before, addClassLevel(before, wizard)!);
    const ids = changes.slots.map((entry) => entry.slot.id);
    expect(ids).toContain('mc.wizard.cantrips');
    expect(ids).toContain('mc.wizard.spells');
    expect(changes.values).toContainEqual({ kind: 'spell-slots', before: [], after: [2] });
  });

  it('lists more picks of an existing slot as added', () => {
    const cleric = (level: number): CharacterBuild => ({ ...fighterAt(level), class: ref('class', 'cleric'), choices: {} });
    const changes = levelUpChanges(srd, cleric(1), addClassLevel(cleric(1), ref('class', 'cleric'))!);
    const spells = changes.slots.find((entry) => entry.slot.id === 'class.spells');
    expect(spells).toMatchObject({ isNew: false });
    expect(spells!.added).toBeGreaterThan(0);
  });
});
