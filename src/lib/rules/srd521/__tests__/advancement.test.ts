import { describe, expect, it } from 'vitest';
import {
  addClassLevel,
  applyLevelUp,
  earnedLevel,
  levelForXp,
  levelUpAvailable,
  levelUpChanges,
  levelUpClassChoices,
  levelUpHitPointsDone,
  levelUpSwapSlots,
  netSwaps,
  withoutSwaps,
  xpForLevel,
  xpChange, xpProgress,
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

describe('applying a level-up plan', () => {
  const champion = { ...fighterBuild().choices, 'class.subclass': [ref('subclass', 'champion')] };

  it('keeps fixed hit points as the fixed method', () => {
    const base = fighterAt(1);
    const build = applyLevelUp(base, { classes: [fighter, fighter], hitPoints: ['fixed', 'fixed'], choices: {} }, 2, srd);
    expect(build.level).toBe(3);
    expect(build.hitPoints).toEqual({ method: 'average', rolls: [] });
    expect(build.levelOrder).toEqual([fighter, fighter]);
  });

  it('stores earlier fixed levels as their value once the player rolls', () => {
    const base = fighterAt(2);
    const maxBefore = deriveCharacterSheet(base, srd).hitPoints.max;
    const build = applyLevelUp(base, { classes: [wizard], hitPoints: [4], choices: {} }, 1, srd);
    expect(build.hitPoints).toEqual({ method: 'rolled', rolls: [6, 4] });
    // Fighter d10: fixed 6 (unchanged); Wizard d6: rolled 4 plus the Constitution modifier
    const sheet = deriveCharacterSheet(build, srd);
    expect(sheet.hitPoints.max).toBe(maxBefore + 4 + sheet.abilities.con.modifier);
    const fixed = applyLevelUp(fighterAt(2, { hitPoints: { method: 'rolled', rolls: [9] } }), { classes: [fighter], hitPoints: ['fixed'], choices: {} }, 1, srd);
    expect(fixed.hitPoints).toEqual({ method: 'rolled', rolls: [9, 6] });
  });

  it('applies only the first levels and drops picks of slots not reached', () => {
    const base = fighterAt(2);
    const plan = { classes: [fighter, fighter], hitPoints: ['fixed', null] as ('fixed' | null)[], choices: { 'class.subclass': [ref('subclass', 'champion')] } };
    expect(applyLevelUp(base, plan, 0, srd)).toEqual(base);
    const third = applyLevelUp(base, plan, 1, srd);
    expect(third.level).toBe(3);
    expect(third.choices['class.subclass']).toEqual([ref('subclass', 'champion')]);
    expect(levelUpHitPointsDone(plan, 1)).toBe(true);
    expect(levelUpHitPointsDone(plan, 2)).toBe(false);
    const onlySubclassLater = applyLevelUp(fighterAt(1), { ...plan, hitPoints: ['fixed', 'fixed'] }, 1, srd);
    expect(onlySubclassLater.choices['class.subclass']).toBeUndefined();
  });

  it('gives a new further class its slots', () => {
    const base = fighterAt(3, { choices: champion });
    const build = applyLevelUp(base, { classes: [wizard], hitPoints: ['fixed'], choices: { 'mc.wizard.cantrips': [] } }, 1, srd);
    expect(build.multiclass).toEqual([{ class: wizard, level: 1 }]);
    expect(build.choices['class.subclass']).toEqual(champion['class.subclass']);
  });
});

describe('replacing picks on a level up', () => {
  const cleric = ref('class', 'cleric');
  const cantrips = [ref('spell', 'guidance'), ref('spell', 'light'), ref('spell', 'sacred-flame')];
  const clericAt = (level: number) =>
    fighterAt(level, { class: cleric, choices: { ...fighterBuild().choices, 'class.cantrips': cantrips, 'class.feature.fighting-style.feat': [] } });

  it('replaces the fighting style feat when the fighter gains a level', () => {
    const plan = {
      classes: [fighter],
      hitPoints: ['fixed' as const],
      choices: {},
      swaps: [{ level: 0, slot: 'class.feature.fighting-style.feat', remove: ref('feat', 'defense'), add: ref('feat', 'archery') }],
    };
    const build = applyLevelUp(fighterAt(1), plan, 1, srd);
    expect(build.choices['class.feature.fighting-style.feat']).toEqual([ref('feat', 'archery')]);
    // Without the level the replacement doesn't apply
    expect(applyLevelUp(fighterAt(1), plan, 0, srd).choices['class.feature.fighting-style.feat']).toEqual([ref('feat', 'defense')]);
  });

  it('allows a replacement only for the class that gains the level', () => {
    const swap = { level: 0, slot: 'class.feature.fighting-style.feat', remove: ref('feat', 'defense'), add: ref('feat', 'archery') };
    const build = applyLevelUp(fighterAt(3), { classes: [wizard], hitPoints: ['fixed'], choices: {}, swaps: [swap] }, 1, srd);
    expect(build.choices['class.feature.fighting-style.feat']).toEqual([ref('feat', 'defense')]);
    const before = resolveBuild(fighterAt(3), srd);
    const after = resolveBuild(build, srd);
    expect(levelUpSwapSlots(before, after, wizard)).toEqual([]);
    expect(levelUpSwapSlots(before, resolveBuild(addClassLevel(fighterAt(3), fighter)!, srd), fighter).map((entry) => entry.slot.id)).toEqual([
      'class.feature.fighting-style.feat',
    ]);
  });

  it('replaces one cantrip per level and skips invalid replacements', () => {
    const base = clericAt(1);
    const swap = (level: number, remove: string, add: string) => ({ level, slot: 'class.cantrips', remove, add });
    const plan = {
      classes: [cleric, cleric],
      hitPoints: ['fixed' as const, 'fixed' as const],
      choices: {},
      swaps: [
        swap(0, ref('spell', 'light'), ref('spell', 'mending')),
        // Second replacement in the same level and slot: ignored
        swap(0, ref('spell', 'guidance'), ref('spell', 'resistance')),
        // Not picked, not a cleric cantrip, already picked, not chosen yet: ignored
        swap(1, ref('spell', 'thaumaturgy'), ref('spell', 'resistance')),
        swap(1, ref('spell', 'guidance'), ref('spell', 'fire-bolt')),
        swap(1, ref('spell', 'guidance'), ref('spell', 'mending')),
        swap(1, ref('spell', 'guidance'), ''),
      ],
    };
    expect(applyLevelUp(base, plan, 2, srd).choices['class.cantrips']).toEqual([ref('spell', 'guidance'), ref('spell', 'mending'), ref('spell', 'sacred-flame')]);
    const second = { ...plan, swaps: [...plan.swaps, swap(1, ref('spell', 'mending'), ref('spell', 'thaumaturgy'))] };
    expect(applyLevelUp(base, second, 2, srd).choices['class.cantrips']).toEqual([ref('spell', 'guidance'), ref('spell', 'thaumaturgy'), ref('spell', 'sacred-flame')]);
  });

  it('replaces one spell of Magic Initiate on any new level', () => {
    const feat = 'species.trait.versatile.feat.magic-initiate';
    const base = fighterAt(1, {
      choices: {
        ...fighterBuild().choices,
        'species.trait.versatile.feat': [ref('feat', 'magic-initiate')],
        [`${feat}.variant`]: ['cleric'],
        [`${feat}.ability`]: ['wis'],
        [`${feat}.cantrips`]: [ref('spell', 'guidance'), ref('spell', 'light')],
        [`${feat}.spell`]: [ref('spell', 'bless')],
      },
    });
    const cantrip = { level: 0, slot: `${feat}.cantrips`, remove: ref('spell', 'light'), add: ref('spell', 'mending') };
    const spell = { level: 0, slot: `${feat}.spell`, remove: ref('spell', 'bless'), add: ref('spell', 'bane') };
    // A wizard level: the feat allows it, cantrip and spell share one replacement
    const build = applyLevelUp(base, { classes: [wizard], hitPoints: ['fixed'], choices: {}, swaps: [cantrip, spell] }, 1, srd);
    expect(build.choices[`${feat}.cantrips`]).toEqual([ref('spell', 'guidance'), ref('spell', 'mending')]);
    expect(build.choices[`${feat}.spell`]).toEqual([ref('spell', 'bless')]);
    const slots = levelUpSwapSlots(resolveBuild(base, srd), resolveBuild(addClassLevel(base, wizard)!, srd), wizard);
    expect(slots.map((entry) => [entry.slot.id, entry.group])).toEqual([
      [`${feat}.cantrips`, `${feat}#spells`],
      [`${feat}.spell`, `${feat}#spells`],
    ]);
  });

  it('names a replacement of a replacement by its first and last pick', () => {
    const base = clericAt(1);
    const swap = (level: number, remove: string, add: string) => ({ level, slot: 'class.cantrips', remove: ref('spell', remove), add: ref('spell', add) });
    const net = (...swaps: ReturnType<typeof swap>[]) => {
      const plan = { classes: [cleric, cleric], hitPoints: ['fixed' as const, 'fixed' as const], choices: {}, swaps };
      return netSwaps(plan, 2, resolveBuild(applyLevelUp(base, plan, 2, srd), srd)).map(({ remove, add }) => [remove, add]);
    };
    expect(net(swap(1, 'mending', 'thaumaturgy'), swap(0, 'light', 'mending'))).toEqual([[ref('spell', 'light'), ref('spell', 'thaumaturgy')]]);
    expect(net(swap(0, 'light', 'mending'), swap(1, 'mending', 'light'))).toEqual([]);
    expect(net(swap(0, 'light', 'mending'), swap(1, 'guidance', 'resistance'))).toEqual([
      [ref('spell', 'light'), ref('spell', 'mending')],
      [ref('spell', 'guidance'), ref('spell', 'resistance')],
    ]);
    // Not a cleric cantrip: it did not apply
    expect(net(swap(0, 'light', 'fire-bolt'))).toEqual([]);
  });

  it('stores pick lists before replacements', () => {
    const plan = { classes: [cleric], hitPoints: ['fixed' as const], choices: {}, swaps: [{ level: 0, slot: 'class.cantrips', remove: ref('spell', 'light'), add: ref('spell', 'mending') }] };
    const shown = [ref('spell', 'guidance'), ref('spell', 'mending'), ref('spell', 'sacred-flame'), ref('spell', 'thaumaturgy')];
    expect(withoutSwaps(plan, 'class.cantrips', shown)).toEqual([...cantrips, ref('spell', 'thaumaturgy')]);
    expect(withoutSwaps(plan, 'class.skills', ['perception'])).toEqual(['perception']);
  });
});

describe('xpChange', () => {
  it('shows the way to the next level before and after', () => {
    // Level 4 needs 2,700, level 5 needs 6,500
    expect(xpChange(4600, 5550, 4)).toEqual({ level: 4, before: 0.5, after: 0.75, reached: null, missing: 950, below: false });
    expect(xpChange(5550, 4600, 4)).toEqual({ level: 4, before: 0.75, after: 0.5, reached: null, missing: 1900, below: false });
  });

  it('names the level the points reach, also several at once', () => {
    expect(xpChange(2380, 2700, 3)).toMatchObject({ level: 3, after: 1, reached: 4, missing: null });
    expect(xpChange(0, 2700, 1)).toMatchObject({ level: 1, after: 1, reached: 4, missing: null });
  });

  it('goes on from a level the points reached before the sheet did', () => {
    expect(xpChange(2700, 3000, 3)).toMatchObject({ level: 4, before: 0, reached: 4, missing: 3500 });
  });

  it('goes back to the way of a level the points no longer reach', () => {
    expect(xpChange(2700, 2520, 3)).toMatchObject({ level: 3, before: 1, reached: null, missing: 180, below: false });
  });

  it('keeps the level when points fall below what it needs', () => {
    expect(xpChange(2950, 2650, 4)).toMatchObject({ level: 4, after: 0, reached: null, missing: 3850, below: true });
  });

  it('has no next level at 20', () => {
    expect(xpChange(355000, 360000, 20)).toEqual({ level: 20, before: 1, after: 1, reached: null, missing: null, below: false });
  });
});
