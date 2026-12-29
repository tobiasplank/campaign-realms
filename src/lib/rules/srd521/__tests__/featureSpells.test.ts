import { describe, expect, it } from 'vitest';
import { deriveCharacterSheet } from '../derive.ts';
import { makeBuild, ref } from './fixtures.ts';
import { srd } from './fixtures.ts';
import { createRulesContent } from '../content.ts';
import { loadSrdSources } from './fixtures.ts';
import { parseContentData } from '../../../srd/schema.ts';
import { emptyPlayState, longRest, playLimits, setSpentUses, shortRest } from '../../../play/state.ts';

const spell = (slug: string) => ref('spell', slug);
const base = { method: 'standard-array' as const, base: { str: 8, dex: 14, con: 13, int: 12, wis: 15, cha: 10 } };

describe('class feature spells', () => {
  it('druid: Speak with Animals always prepared, Find Familiar through Wild Companion with a use of Wild Shape', () => {
    const level1 = deriveCharacterSheet(makeBuild({ level: 1, class: ref('class', 'druid'), abilities: base }), srd);
    expect(level1.spellcasting?.alwaysPrepared).toContain(spell('speak-with-animals'));
    expect(level1.spellcasting?.featureSpells).toEqual([]);
    const level2 = deriveCharacterSheet(makeBuild({ level: 2, class: ref('class', 'druid'), abilities: base }), srd);
    expect(level2.spellcasting?.featureSpells).toEqual([spell('find-familiar')]);
    expect(level2.freeCasts).toContainEqual({ spell: spell('find-familiar'), key: 'wild-shape', max: 2, counter: true });
  });

  it('druid Magician: the extra cantrip belongs to the class', () => {
    const sheet = deriveCharacterSheet(
      makeBuild({
        level: 1,
        class: ref('class', 'druid'),
        abilities: base,
        choices: { 'class.feature.primal-order.order': ['magician'], 'class.feature.primal-order.order.magician.cantrips': [spell('guidance')] },
      }),
      srd,
    );
    expect(sheet.spellcasting?.featureCantrips).toEqual([spell('guidance')]);
  });

  it('ranger: Hunter\'s Mark spends Favored Enemy uses', () => {
    const sheet = deriveCharacterSheet(makeBuild({ level: 1, class: ref('class', 'ranger'), abilities: base }), srd);
    expect(sheet.spellcasting?.alwaysPrepared).toContain(spell('hunters-mark'));
    expect(sheet.freeCasts).toEqual([{ spell: spell('hunters-mark'), key: 'favored-enemy', max: 2, counter: true }]);
  });

  it('paladin: Divine Smite at level 2 and Find Steed at level 5, each once per Long Rest', () => {
    const level1 = deriveCharacterSheet(makeBuild({ level: 1, class: ref('class', 'paladin'), abilities: base }), srd);
    expect(level1.freeCasts).toEqual([]);
    const level5 = deriveCharacterSheet(makeBuild({ level: 5, class: ref('class', 'paladin'), abilities: base }), srd);
    expect(level5.spellcasting?.alwaysPrepared).toEqual(expect.arrayContaining([spell('divine-smite'), spell('find-steed')]));
    expect(level5.freeCasts.map((cast) => [cast.key, cast.max, cast.counter])).toEqual([
      ['free-divine-smite', 1, false],
      ['free-find-steed', 1, false],
    ]);
  });
});

describe('feat and species spells', () => {
  it('Magic Initiate forms its own group with the chosen ability and one free cast of its spell', () => {
    const sheet = deriveCharacterSheet(
      makeBuild({
        level: 1,
        class: ref('class', 'fighter'),
        background: ref('background', 'sage'),
        abilities: base,
        choices: {
          'background.feat.magic-initiate.ability': ['wis'],
          'background.feat.magic-initiate.cantrips': [spell('light'), spell('mage-hand')],
          'background.feat.magic-initiate.spell': [spell('find-familiar')],
        },
      }),
      srd,
    );
    expect(sheet.spellGroups).toEqual([
      {
        key: 'background.feat.magic-initiate',
        source: 'feat',
        ref: ref('feat', 'magic-initiate'),
        ability: 'wis',
        saveDc: 12,
        attackBonus: 4,
        cantrips: [spell('light'), spell('mage-hand')],
        spells: [spell('find-familiar')],
      },
    ]);
    expect(sheet.freeCasts).toEqual([{ spell: spell('find-familiar'), key: 'free-find-familiar', max: 1, counter: false }]);
  });

  it('Elven Lineage adds its spells by character level, the later ones once per Long Rest', () => {
    const build = (level: number) =>
      makeBuild({
        level,
        class: ref('class', 'fighter'),
        species: ref('species', 'elf'),
        abilities: base,
        choices: { 'species.option.elven-lineage': ['drow'], 'species.spellcasting-ability': ['cha'] },
      });
    const level1 = deriveCharacterSheet(build(1), srd);
    expect(level1.spellGroups).toMatchObject([{ key: 'species', ability: 'cha', saveDc: 10, cantrips: [spell('dancing-lights')], spells: [] }]);
    expect(level1.freeCasts).toEqual([]);
    const level5 = deriveCharacterSheet(build(5), srd);
    expect(level5.spellGroups[0].spells).toEqual([spell('faerie-fire'), spell('darkness')]);
    expect(level5.freeCasts.map((cast) => cast.key)).toEqual(['free-faerie-fire', 'free-darkness']);
  });

  it('Forest Gnome casts Speak with Animals as often as the Proficiency Bonus; Tiefling knows Thaumaturgy', () => {
    const gnome = deriveCharacterSheet(
      makeBuild({ level: 5, class: ref('class', 'fighter'), species: ref('species', 'gnome'), abilities: base, choices: { 'species.option.gnomish-lineage': ['forest-gnome'] } }),
      srd,
    );
    expect(gnome.freeCasts).toEqual([{ spell: spell('speak-with-animals'), key: 'free-speak-with-animals', max: 3, counter: false }]);
    expect(gnome.spellGroups[0].ability).toBeNull();
    const tiefling = deriveCharacterSheet(
      makeBuild({ level: 1, class: ref('class', 'fighter'), species: ref('species', 'tiefling'), abilities: base, choices: { 'species.option.fiendish-legacy': ['infernal'] } }),
      srd,
    );
    expect(tiefling.spellGroups[0].cantrips).toEqual([spell('fire-bolt'), spell('thaumaturgy')]);
  });
});

describe('free casts that come back after a Short Rest (plan 20261222_plan_assistant_gaps.md, step 4)', () => {
  const reedfolk = {
    creatureType: 'humanoid', sizes: ['medium'], height: { en: '5 feet' }, speed: 30,
    traits: [{ key: 'ford', level: 1, name: { en: 'Ford' }, description: { en: 'x' }, grants: [{ type: 'cast-spells', spells: [{ level: 1, spell: 'fog-cloud', free: 1 }] }] }],
    options: { ford: [{ key: 'spring', name: { en: 'Spring' }, spells: [{ level: 1, spell: 'misty-step', free: 1, recharge: 'short' }] }, { key: 'marsh', name: { en: 'Marsh' } }] },
    spellcastingAbilities: ['int', 'wis'],
  };
  const parse = (data: unknown) => parseContentData('species', data);

  it('keeps the recharge strict', () => {
    expect(parse(reedfolk)).not.toBeNull();
    const withSpell = (entry: object) => parse({ ...reedfolk, options: { ford: [{ ...reedfolk.options.ford[0], spells: [{ level: 1, spell: 'misty-step', ...entry }] }, reedfolk.options.ford[1]] } });
    expect(withSpell({ free: 1, recharge: 'long' })).not.toBeNull();
    expect(withSpell({ free: 1, recharge: 'dawn' })).toBeNull();
    expect(withSpell({ recharge: 'short' })).toBeNull();
    expect(withSpell({ free: { counter: 'rage' }, recharge: 'short' })).toBeNull();
  });

  it('gives only these casts back after a Short Rest', () => {
    const data = parse(reedfolk);
    if (!data) throw new Error('Test species does not parse');
    const id = '00000000-0000-7000-8000-000000000904';
    const content = createRulesContent([...loadSrdSources(), { kind: 'species', ref: `campaign:${id}@1`, name: { en: 'Reedfolk' }, description: { en: '' }, data }]);
    const sheet = deriveCharacterSheet(makeBuild({ level: 1, class: ref('class', 'fighter'), species: `campaign:${id}@1`, abilities: base, choices: { 'species.option.ford': ['spring'], 'species.spellcasting-ability': ['wis'] } }), content);
    const limits = playLimits(sheet, content, null);
    expect(limits.uses.filter((use) => use.key.startsWith('free-')).map((use) => [use.key, use.max, use.recharge])).toEqual([['free-fog-cloud', 1, 'long'], ['free-misty-step', 1, 'short']]);
    const spent = setSpentUses(setSpentUses(emptyPlayState(), limits, 'free-fog-cloud', 1), limits, 'free-misty-step', 1);
    expect(shortRest(spent, limits).spentUses).toEqual({ 'free-fog-cloud': 1 });
    expect(longRest(spent, limits).spentUses).toEqual({});
  });
});

