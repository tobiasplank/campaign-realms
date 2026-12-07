import { describe, expect, it } from 'vitest';
import { resolveBuild } from '../choices.ts';
import { deriveCharacterSheet } from '../derive.ts';
import { laterLevelDice } from '../hitPoints.ts';
import { classPrefixOf, isClassSpellSlotId, isSubclassSlotId, MULTICLASS_SPELL_SLOTS, sharedSpellSlots, spellcastingProgression } from '../multiclass.ts';
import { parseCharacterBuild } from '../parse.ts';
import { validateCharacterBuild } from '../validate.ts';
import type { CharacterBuild, Issue } from '../types.ts';
import { fighterBuild, ref, srd } from './fixtures.ts';

const summary = (issues: Issue[]) => issues.map((i) => `${i.severity}:${i.code}@${i.path}`);
const classData = (slug: string) => srd.get('class', ref('class', slug))!.data;

/** Fighter 3 / Wizard 2: Strength 17 and Intelligence 14 meet both prerequisites */
function fighterWizard(patch: Partial<CharacterBuild> = {}): CharacterBuild {
  const base = fighterBuild();
  return {
    ...base,
    level: 5,
    abilities: { method: 'standard-array', base: { str: 15, dex: 10, con: 13, int: 14, wis: 8, cha: 12 } },
    multiclass: [{ class: ref('class', 'wizard'), level: 2 }],
    choices: {
      ...base.choices,
      'class.skills': ['history', 'insight'],
      'class.subclass': [ref('subclass', 'champion')],
      'mc.wizard.feature.scholar.expertise': ['history'],
      'mc.wizard.cantrips': [ref('spell', 'fire-bolt'), ref('spell', 'light'), ref('spell', 'mage-hand')],
      'mc.wizard.spellbook': ['magic-missile', 'shield', 'sleep', 'detect-magic', 'feather-fall', 'mage-armor', 'burning-hands', 'thunderwave'].map((slug) => ref('spell', slug)),
      'mc.wizard.spells': [ref('spell', 'magic-missile'), ref('spell', 'shield'), ref('spell', 'sleep'), ref('spell', 'detect-magic'), ref('spell', 'feather-fall')],
    },
    ...patch,
  };
}

describe('multiclass slots', () => {
  it('gives further classes their own slot prefix and only their multiclass traits', () => {
    const resolved = resolveBuild(fighterWizard(), srd);
    const ids = resolved.slots.map((slot) => slot.id);
    expect(resolved.classes.map((cls) => [cls.entry.ref, cls.level, cls.prefix])).toEqual([
      [ref('class', 'fighter'), 3, 'class'],
      [ref('class', 'wizard'), 2, 'mc.wizard'],
    ]);
    expect(ids).toContain('class.subclass');
    expect(ids).toContain('mc.wizard.cantrips');
    expect(ids).toContain('mc.wizard.spells');
    // Wizard 2 has no subclass yet; a further class gets no skills or starting equipment.
    expect(ids).not.toContain('mc.wizard.subclass');
    expect(ids).not.toContain('mc.wizard.skills');
    expect(ids).not.toContain('mc.wizard.equipment');
  });

  it('offers the multiclass skill choice of a rogue', () => {
    const build = fighterWizard({ multiclass: [{ class: ref('class', 'rogue'), level: 1 }], level: 4 });
    const skills = resolveBuild(build, srd).slots.find((slot) => slot.id === 'mc.rogue.skills');
    expect(skills).toMatchObject({ kind: 'skill', count: 1 });
    expect(skills?.options).toContain('stealth');
    expect(skills?.options).not.toContain('arcana');
  });

  it('recognizes class slot ids of every class', () => {
    expect(isSubclassSlotId('class.subclass')).toBe(true);
    expect(isSubclassSlotId('mc.wizard.subclass')).toBe(true);
    expect(isSubclassSlotId('mc.wizard.subclass.feature.x')).toBe(false);
    expect(isClassSpellSlotId('mc.cleric.spells')).toBe(true);
    expect(isClassSpellSlotId('class.cantrips')).toBe(true);
    expect(isClassSpellSlotId('species.spells')).toBe(false);
    expect(classPrefixOf('mc.wizard.cantrips')).toBe('mc.wizard');
    expect(classPrefixOf('class.skills')).toBe('class');
    expect(classPrefixOf('background.tools.0')).toBeNull();
  });
});

describe('multiclass sheet', () => {
  const sheet = deriveCharacterSheet(fighterWizard(), srd);

  it('uses the character level for the proficiency bonus and lists the classes', () => {
    expect(sheet.level).toBe(5);
    expect(sheet.proficiencyBonus).toBe(3);
    expect(sheet.classes).toEqual([
      { ref: ref('class', 'fighter'), level: 3, subclass: ref('subclass', 'champion') },
      { ref: ref('class', 'wizard'), level: 2, subclass: null },
    ]);
  });

  it('rolls hit points per class and pools hit dice by die', () => {
    expect(laterLevelDice(resolveBuild(fighterWizard(), srd))).toEqual([10, 10, 6, 6]);
    // 10 + 6 + 6 + 4 + 4, plus Constitution +2 on each of 5 levels
    expect(sheet.hitPoints.max).toBe(40);
    expect(sheet.hitPoints.dice).toEqual([
      { die: 10, count: 3 },
      { die: 6, count: 2 },
    ]);
  });

  it('adds no saving throws of a further class', () => {
    expect(sheet.abilities.int.saveProficient).toBe(false);
    expect(sheet.abilities.str.saveProficient).toBe(true);
  });

  it('uses the class table when only one class has Spellcasting', () => {
    expect(sheet.spellcastingClasses).toHaveLength(1);
    expect(sheet.spellcasting).toMatchObject({ class: ref('class', 'wizard'), prefix: 'mc.wizard', spellSlots: [3], maxSpellLevel: 1 });
  });

  it('is valid', () => {
    expect(summary(validateCharacterBuild(fighterWizard(), srd, { multiclass: true }))).toEqual([]);
  });
});

describe('shared spell slots', () => {
  it('reads the progression of the SRD classes', () => {
    expect(spellcastingProgression(classData('wizard'))).toBe('full');
    expect(spellcastingProgression(classData('paladin'))).toBe('half');
    expect(spellcastingProgression(classData('warlock'))).toBeNull();
    expect(spellcastingProgression(classData('fighter'))).toBeNull();
  });

  it('matches the full caster table', () => {
    const wizard = classData('wizard');
    for (const row of wizard.levels) expect(MULTICLASS_SPELL_SLOTS[row.level - 1]).toEqual(row.spellSlots);
  });

  it('adds full levels and half of half caster levels, rounded up', () => {
    const entry = (slug: string, level: number) => ({ data: classData(slug), level, row: classData(slug).levels.find((row) => row.level === level) ?? null });
    expect(sharedSpellSlots([entry('cleric', 3), entry('wizard', 2)])).toEqual([4, 3, 2]);
    expect(sharedSpellSlots([entry('paladin', 3), entry('sorcerer', 3)])).toEqual([4, 3, 2]);
    expect(sharedSpellSlots([entry('paladin', 2), entry('fighter', 3)])).toEqual(classData('paladin').levels[1].spellSlots);
    // Pact Magic doesn't count toward the table.
    expect(sharedSpellSlots([entry('warlock', 3), entry('wizard', 2)])).toEqual([3]);
  });

  it('shares the slots on the sheet and keeps spells per class', () => {
    const build = fighterWizard({
      class: ref('class', 'cleric'),
      level: 4,
      abilities: { method: 'standard-array', base: { str: 8, dex: 10, con: 13, int: 14, wis: 15, cha: 12 } },
      multiclass: [{ class: ref('class', 'wizard'), level: 1 }],
      choices: {},
    });
    const sheet = deriveCharacterSheet(build, srd);
    expect(sheet.spellcastingClasses.map((info) => [info.prefix, info.maxSpellLevel])).toEqual([
      ['class', 2],
      ['mc.wizard', 1],
    ]);
    for (const info of sheet.spellcastingClasses) expect(info.spellSlots).toEqual([4, 3]);
  });
});

describe('multiclass validation', () => {
  it('requires 13 in the primary abilities of every class', () => {
    const build = fighterWizard({ abilities: { method: 'standard-array', base: { str: 15, dex: 14, con: 13, int: 8, wis: 10, cha: 12 } } });
    expect(summary(validateCharacterBuild(build, srd))).toContain('error:multiclass.prerequisite@multiclass');
    const issue = validateCharacterBuild(build, srd).find((i) => i.code === 'multiclass.prerequisite');
    expect(issue?.params).toEqual({ ref: ref('class', 'wizard') });
  });

  it('follows the campaign rule', () => {
    expect(summary(validateCharacterBuild(fighterWizard(), srd, { multiclass: false }))).toContain('error:multiclass.not-allowed@multiclass');
  });

  it('keeps at least one level for the first class and lists each class once', () => {
    expect(summary(validateCharacterBuild(fighterWizard({ level: 2, multiclass: [{ class: ref('class', 'wizard'), level: 2 }] }), srd))).toContain(
      'error:multiclass.levels-exceed@multiclass',
    );
    expect(summary(validateCharacterBuild(fighterWizard({ multiclass: [{ class: ref('class', 'fighter'), level: 2 }] }), srd))).toContain(
      'error:multiclass.duplicate@multiclass.0',
    );
  });

  it('counts the sum of class levels against the starting level', () => {
    expect(summary(validateCharacterBuild(fighterWizard(), srd, { maxStartingLevel: 4 }))).toContain('error:level.not-allowed@level');
  });
});

describe('multiclass builds in the parser', () => {
  it('accepts further classes and level suffixes in slot ids', () => {
    const build = fighterWizard({ choices: { ...fighterWizard().choices, 'class.feature.ability-score-improvement@8': ['x'] } });
    expect(parseCharacterBuild(JSON.parse(JSON.stringify(build)))).toEqual(build);
  });

  it('rejects broken class lists', () => {
    const parse = (multiclass: unknown) => parseCharacterBuild({ ...JSON.parse(JSON.stringify(fighterWizard())), multiclass });
    expect(parse([])).toBeNull();
    expect(parse([{ class: 'srd:feat:alert', level: 1 }])).toBeNull();
    expect(parse([{ class: ref('class', 'wizard'), level: 0 }])).toBeNull();
    expect(parse([{ class: ref('class', 'wizard'), level: 1, extra: true }])).toBeNull();
  });
});
