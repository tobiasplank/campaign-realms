import { describe, expect, it } from 'vitest';
import { resolveBuild } from '../choices.ts';
import { abilityScoresBefore } from '../abilities.ts';
import { deriveCharacterSheet } from '../derive.ts';
import { refKey } from '../content.ts';
import { validateCharacterBuild } from '../validate.ts';
import type { CharacterBuild, Issue } from '../types.ts';
import { fighterBuild, makeBuild, ref, srd } from './fixtures.ts';

const summary = (issues: Issue[]) => issues.map((i) => `${i.severity}:${i.code}@${i.path}`);
const slotIds = (build: CharacterBuild) => resolveBuild(build, srd).slots.map((slot) => slot.id);
const slot = (build: CharacterBuild, id: string) => resolveBuild(build, srd).slots.find((candidate) => candidate.id === id);

const ASI = 'class.feature.ability-score-improvement';
const asiFeat = ref('feat', 'ability-score-improvement');

describe('subclasses', () => {
  it('offers the subclasses of the class from the subclass level on', () => {
    expect(slotIds(makeBuild({ level: 2, class: ref('class', 'fighter') }))).not.toContain('class.subclass');
    const subclass = slot(makeBuild({ level: 3, class: ref('class', 'fighter') }), 'class.subclass');
    expect(subclass).toMatchObject({ kind: 'subclass', count: 1, options: [ref('subclass', 'champion')] });
    expect(summary(validateCharacterBuild(makeBuild({ level: 3, class: ref('class', 'fighter') }), srd))).toContain(
      'incomplete:choice.incomplete@class.subclass',
    );
  });

  it('applies subclass features up to the character level', () => {
    const build = makeBuild({ level: 7, class: ref('class', 'fighter'), choices: { 'class.subclass': [ref('subclass', 'champion')] } });
    const resolved = resolveBuild(build, srd);
    expect(resolved.subclass?.ref).toBe(ref('subclass', 'champion'));
    const keys = resolved.features.filter((feature) => feature.source === 'subclass').map((feature) => feature.key);
    expect(keys).toEqual(['improved-critical', 'remarkable-athlete', 'additional-fighting-style']);
    expect(resolved.slots.find((s) => s.id === 'subclass.feature.additional-fighting-style.feat')).toMatchObject({ kind: 'feat', count: 1 });
  });

  it('rejects a subclass of another class', () => {
    const build = makeBuild({ level: 3, class: ref('class', 'fighter'), choices: { 'class.subclass': [ref('subclass', 'thief')] } });
    expect(summary(validateCharacterBuild(build, srd))).toContain('error:choice.invalid@class.subclass');
    expect(resolveBuild(build, srd).subclass).toBeNull();
  });
});

describe('features repeated in the class table', () => {
  it('asks for a feat at every Ability Score Improvement level', () => {
    const ids = slotIds(makeBuild({ level: 8, class: ref('class', 'fighter') }));
    expect(ids).toEqual(expect.arrayContaining([`${ASI}.feat`, `${ASI}@6.feat`, `${ASI}@8.feat`]));
    expect(ids).not.toContain(`${ASI}@12.feat`);
    // The level 1 slot ids stay as they were
    expect(ids).toContain('class.feature.fighting-style.feat');
  });

  it('repeats Expertise at rogue level 6', () => {
    const repeated = slot(makeBuild({ level: 6, class: ref('class', 'rogue') }), 'class.feature.expertise@6.expertise');
    expect(repeated).toMatchObject({ kind: 'expertise', count: 2 });
  });

  it('applies fixed grants only once', () => {
    // Draconic Resilience: +1 hit point per level, regardless of later rows
    const build = makeBuild({
      level: 5,
      class: ref('class', 'sorcerer'),
      abilities: { method: 'standard-array', base: { str: 8, dex: 14, con: 13, int: 10, wis: 12, cha: 15 } },
      choices: { 'class.subclass': [ref('subclass', 'draconic-sorcery')] },
    });
    // d6: 6 + 4 * 4 at CON +1 per level, plus 5 from Draconic Resilience
    expect(deriveCharacterSheet(build, srd).hitPoints.max).toBe(6 + 1 + 4 * (4 + 1) + 5);
  });
});

describe('ability score increases', () => {
  const levelEight = (choices: Record<string, string[]>): CharacterBuild => {
    const base = fighterBuild();
    return {
      ...base,
      level: 8,
      choices: {
        ...base.choices,
        'class.subclass': [ref('subclass', 'champion')],
        [`${ASI}.feat`]: [asiFeat],
        [`${ASI}@6.feat`]: [asiFeat],
        [`${ASI}@8.feat`]: [asiFeat],
        ...choices,
      },
    };
  };

  it('adds the points of every Ability Score Improvement', () => {
    const build = levelEight({
      [`${ASI}.feat.ability-score-improvement.abilities`]: ['str', 'str'],
      [`${ASI}@6.feat.ability-score-improvement.abilities`]: ['con', 'dex'],
      [`${ASI}@8.feat.ability-score-improvement.abilities`]: ['con', 'con'],
    });
    const sheet = deriveCharacterSheet(build, srd);
    // STR 15 + 2 (background) + 2; CON 13 + 1 + 1 + 2; DEX 14 + 1
    expect(sheet.abilities.str).toMatchObject({ base: 15, score: 19 });
    expect(sheet.abilities.con.score).toBe(17);
    expect(sheet.abilities.dex.score).toBe(15);
    const issues = summary(validateCharacterBuild(build, srd));
    expect(issues.filter((issue) => issue.includes('ability-score-improvement'))).toEqual([]);
  });

  it('caps general feats at 20 and allows two points on one ability', () => {
    const build = levelEight({
      [`${ASI}.feat.ability-score-improvement.abilities`]: ['str', 'str'],
      [`${ASI}@6.feat.ability-score-improvement.abilities`]: ['str', 'str'],
    });
    expect(deriveCharacterSheet(build, srd).abilities.str.score).toBe(20);
    expect(summary(validateCharacterBuild(build, srd))).toContain(`error:abilities.above-maximum@${ASI}@6.feat.ability-score-improvement.abilities`);
  });

  it('shows each feat the scores left by the feats before it', () => {
    const build = levelEight({
      [`${ASI}.feat.ability-score-improvement.abilities`]: ['str', 'str'],
      [`${ASI}@6.feat.ability-score-improvement.abilities`]: ['con', 'con'],
    });
    const resolved = resolveBuild(build, srd);
    // STR 15 + 2 (background) before the first feat, + 2 before the second
    expect(abilityScoresBefore(resolved, `${ASI}.feat.ability-score-improvement.abilities`).str).toBe(17);
    expect(abilityScoresBefore(resolved, `${ASI}@6.feat.ability-score-improvement.abilities`).str).toBe(19);
  });

  it('rejects three points on one ability', () => {
    const build = levelEight({ [`${ASI}.feat.ability-score-improvement.abilities`]: ['dex', 'dex', 'dex'] });
    const issues = summary(validateCharacterBuild(build, srd));
    expect(issues).toContain(`error:choice.duplicate@${ASI}.feat.ability-score-improvement.abilities`);
    expect(deriveCharacterSheet(build, srd).abilities.dex.score).toBe(16);
  });

  it('lets Epic Boons go up to 30', () => {
    const boon = slot(
      makeBuild({ level: 19, class: ref('class', 'fighter'), choices: { 'class.feature.epic-boon.feat': [ref('feat', 'boon-of-fate')] } }),
      'class.feature.epic-boon.feat.boon-of-fate.abilities',
    );
    expect(boon).toMatchObject({ kind: 'ability-increase', count: 1, maximum: 30 });
  });
});

describe('class option lists', () => {
  const warlock = (level: number, invocations: string[]) =>
    makeBuild({ level, class: ref('class', 'warlock'), choices: { 'class.options.eldritch-invocations': invocations } });

  it('takes the number of invocations from the class counter and filters by level', () => {
    const list = slot(warlock(5, []), 'class.options.eldritch-invocations');
    expect(list).toMatchObject({ kind: 'class-option', count: 5 });
    expect(list?.options).toContain('thirsting-blade');
    expect(list?.options).not.toContain('lifedrinker');
    expect(slot(warlock(1, []), 'class.options.eldritch-invocations')?.options).not.toContain('agonizing-blast');
  });

  it('checks option prerequisites', () => {
    const issues = summary(validateCharacterBuild(warlock(5, ['thirsting-blade']), srd));
    expect(issues).toContain('error:class-option.prerequisite@class.options.eldritch-invocations');
    const fine = summary(validateCharacterBuild(warlock(5, ['pact-of-the-blade', 'thirsting-blade']), srd));
    expect(fine).not.toContain('error:class-option.prerequisite@class.options.eldritch-invocations');
  });

  it('allows repeatable options more than once, each with its own choices', () => {
    const build = warlock(5, ['lessons-of-the-first-ones', 'lessons-of-the-first-ones', 'armor-of-shadows', 'armor-of-shadows']);
    const resolved = resolveBuild(build, srd);
    expect(resolved.picks.get('class.options.eldritch-invocations')).toEqual(['lessons-of-the-first-ones', 'lessons-of-the-first-ones', 'armor-of-shadows']);
    const ids = resolved.slots.map((s) => s.id);
    expect(ids).toContain('class.options.eldritch-invocations.lessons-of-the-first-ones.feat');
    expect(ids).toContain('class.options.eldritch-invocations.lessons-of-the-first-ones@2.feat');
    expect(summary(validateCharacterBuild(build, srd))).toContain('error:choice.duplicate@class.options.eldritch-invocations');
  });

  it('counts Metamagic per level the feature appears at', () => {
    const count = (level: number) => slot(makeBuild({ level, class: ref('class', 'sorcerer') }), 'class.options.metamagic')?.count;
    expect(count(1)).toBeUndefined();
    expect(count(2)).toBe(2);
    expect(count(9)).toBe(2);
    expect(count(10)).toBe(4);
    expect(count(17)).toBe(6);
  });
});

describe('spells', () => {
  const cleric = (level: number, choices: Record<string, string[]> = {}) =>
    makeBuild({
      level,
      class: ref('class', 'cleric'),
      abilities: { method: 'standard-array', base: { str: 14, dex: 8, con: 13, int: 10, wis: 15, cha: 12 } },
      choices: { 'class.subclass': [ref('subclass', 'life-domain')], ...choices },
    });

  it('offers cantrips and prepared spells of the class list up to the highest slot level', () => {
    const resolved = resolveBuild(cleric(5), srd);
    const cantrips = resolved.slots.find((s) => s.id === 'class.cantrips');
    const spells = resolved.slots.find((s) => s.id === 'class.spells');
    expect(cantrips).toMatchObject({ kind: 'cantrip', count: 4, spellList: 'cleric', spellLevel: 0 });
    expect(cantrips?.options).toContain(ref('spell', 'sacred-flame'));
    expect(spells).toMatchObject({ kind: 'spell', count: 9, spellList: 'cleric', maxSpellLevel: 3 });
    expect(spells?.options).toContain(ref('spell', 'spirit-guardians'));
    expect(spells?.options).not.toContain(ref('spell', 'guardian-of-faith'));
    expect(spells?.options).not.toContain(ref('spell', 'sacred-flame'));
    expect(spells?.options).not.toContain(ref('spell', 'fireball'));
  });

  it('uses the pact slot level for warlocks', () => {
    expect(slot(makeBuild({ level: 5, class: ref('class', 'warlock') }), 'class.spells')).toMatchObject({ count: 6, maxSpellLevel: 3 });
  });

  it('has no spell slots for classes without spellcasting', () => {
    const ids = slotIds(makeBuild({ level: 5, class: ref('class', 'fighter') }));
    expect(ids).not.toContain('class.cantrips');
    expect(ids).not.toContain('class.spells');
  });

  it('keeps subclass spells prepared from their level on', () => {
    const sheet = deriveCharacterSheet(cleric(5, { 'class.spells': [ref('spell', 'shield-of-faith')] }), srd);
    expect(sheet.spellcasting?.alwaysPrepared.sort()).toEqual(
      ['aid', 'bless', 'cure-wounds', 'lesser-restoration', 'mass-healing-word', 'revivify'].map((slug) => ref('spell', slug)),
    );
    expect(sheet.spellcasting?.preparedList).toEqual([ref('spell', 'shield-of-faith')]);
  });

  it('gives the place of a spell back that a class or subclass always prepares, for every class', () => {
    const checked = new Set<string>();
    for (const subclass of srd.list('subclass')) {
      const cls = srd.resolve('class', subclass.data.class)!;
      const build = (choices = {}) => makeBuild({ level: 20, class: cls, choices: { 'class.subclass': [subclass.ref], ...(refKey(subclass.ref) === 'circle-of-the-land' ? { 'subclass.feature.circle-of-the-land-spells.spells': ['polar'] } : {}), ...choices } });
      const always = deriveCharacterSheet(build(), srd).spellcasting?.alwaysPrepared ?? [];
      const slot = resolveBuild(build(), srd).slots.find(({ id }) => id === 'class.spells');
      const both = always.filter((spell) => slot?.options?.includes(spell));
      if (!slot || both.length === 0) continue;
      const other = slot.options!.find((spell) => !always.includes(spell))!;
      // Both were prepared before the subclass brought them
      const stored = [...both.slice(0, 2), other];
      const resolved = resolveBuild(build({ 'class.spells': stored }), srd);
      expect(resolved.picks.get('class.spells'), subclass.ref).toEqual([other]);
      expect(resolved.placeless.get('class.spells')?.stored).toEqual(stored);
      const sheet = deriveCharacterSheet(build({ 'class.spells': stored }), srd).spellcasting!;
      expect(sheet.alwaysPrepared).toEqual(expect.arrayContaining(both));
      expect(sheet.preparedList).toEqual([other]);
      checked.add(refKey(cls));
    }
    expect([...checked].sort()).toEqual(['bard', 'cleric', 'druid', 'paladin', 'ranger', 'sorcerer', 'warlock']);
  });

  it('leaves a spell its place that another class always prepares', () => {
    // Sleet Storm through the druid's circle, and prepared by the wizard with Intelligence
    const storm = ref('spell', 'sleet-storm');
    const build = makeBuild({
      level: 10,
      class: ref('class', 'druid'),
      multiclass: [{ class: ref('class', 'wizard'), level: 5 }],
      choices: { 'class.subclass': [ref('subclass', 'circle-of-the-land')], 'subclass.feature.circle-of-the-land-spells.spells': ['polar'], 'class.spells': [storm], 'mc.wizard.spellbook': [storm], 'mc.wizard.spells': [storm] },
    });
    const { picks } = resolveBuild(build, srd);
    expect(picks.get('class.spells')).toEqual([]);
    expect(picks.get('mc.wizard.spells')).toEqual([storm]);
  });

  it('takes the circle spells from the chosen land, next to Speak with Animals from Druidic', () => {
    const build = makeBuild({
      level: 3,
      class: ref('class', 'druid'),
      choices: {
        'class.subclass': [ref('subclass', 'circle-of-the-land')],
        'subclass.feature.circle-of-the-land-spells.spells': ['arid'],
      },
    });
    expect(deriveCharacterSheet(build, srd).spellcasting?.alwaysPrepared.sort()).toEqual(
      ['blur', 'burning-hands', 'fire-bolt', 'speak-with-animals'].map((slug) => ref('spell', slug)),
    );
  });
});

describe('pruneChoices', () => {
  it('drops picks of slots above the new level', async () => {
    const { pruneChoices } = await import('../choices.ts');
    const build = makeBuild({
      level: 8,
      class: ref('class', 'fighter'),
      choices: {
        'class.subclass': [ref('subclass', 'champion')],
        [`${ASI}.feat`]: [asiFeat],
        [`${ASI}.feat.ability-score-improvement.abilities`]: ['str', 'str'],
        [`${ASI}@8.feat`]: [asiFeat],
        'class.feature.fighting-style.feat': [ref('feat', 'defense')],
      },
    });
    expect(Object.keys(pruneChoices({ ...build, level: 6 }, srd).choices).sort()).toEqual(
      ['class.feature.fighting-style.feat', 'class.subclass', `${ASI}.feat`, `${ASI}.feat.ability-score-improvement.abilities`].sort(),
    );
    expect(Object.keys(pruneChoices({ ...build, level: 2 }, srd).choices)).toEqual(['class.feature.fighting-style.feat']);
  });
});
