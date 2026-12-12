import { describe, expect, it } from 'vitest';
import { deriveCharacterSheet } from '../derive.ts';
import { makeBuild, ref } from './fixtures.ts';
import { srd } from './fixtures.ts';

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
