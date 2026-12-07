import { describe, expect, it } from 'vitest';
import { resolveBuild } from '../choices.ts';
import { deriveCharacterSheet } from '../derive.ts';
import { restChanges, restOverride, restSwapSlots, speciesCantripId, withRestChoices } from '../restChoices.ts';
import { makeBuild, ref, srd } from './fixtures.ts';

const spell = (slug: string) => ref('spell', slug);
const abilities = { method: 'standard-array' as const, base: { str: 8, dex: 14, con: 13, int: 15, wis: 12, cha: 10 } };

const swapsOf = (build: ReturnType<typeof makeBuild>) =>
  Object.fromEntries(restSwapSlots(resolveBuild(build, srd), srd).map((swap) => [swap.slot.id, swap.limit]));

describe('restSwapSlots', () => {
  it('wizard: any prepared spell, one cantrip', () => {
    expect(swapsOf(makeBuild({ level: 1, class: ref('class', 'wizard'), abilities }))).toEqual({ 'class.spells': null, 'class.cantrips': 1 });
  });

  it('paladin: one prepared spell, any Weapon Mastery', () => {
    expect(swapsOf(makeBuild({ level: 1, class: ref('class', 'paladin'), abilities }))).toEqual({ 'class.spells': 1, 'class.feature.weapon-mastery.weapons': null });
  });

  it('fighter: one Weapon Mastery', () => {
    expect(swapsOf(makeBuild({ level: 1, class: ref('class', 'fighter'), abilities }))).toEqual({ 'class.feature.weapon-mastery.weapons': 1 });
  });

  it('Circle of the Land: the land, any time', () => {
    const build = makeBuild({ level: 3, class: ref('class', 'druid'), abilities, choices: { 'class.subclass': [ref('subclass', 'circle-of-the-land')] } });
    expect(swapsOf(build)).toMatchObject({ 'class.spells': null, 'subclass.feature.circle-of-the-land-spells.spells': null });
  });

  it('High Elf: the cantrip from the Wizard list, Wood Elf: nothing', () => {
    const high = makeBuild({ level: 1, class: ref('class', 'fighter'), species: ref('species', 'elf'), abilities, choices: { 'species.option.elven-lineage': ['high-elf'] } });
    const slots = restSwapSlots(resolveBuild(high, srd), srd);
    const cantrip = slots.find((swap) => swap.slot.id === speciesCantripId('elven-lineage'));
    expect(cantrip?.picks).toEqual([spell('prestidigitation')]);
    expect(cantrip?.slot.options).toContain(spell('fire-bolt'));
    const wood = makeBuild({ level: 1, class: ref('class', 'fighter'), species: ref('species', 'elf'), abilities, choices: { 'species.option.elven-lineage': ['wood-elf'] } });
    expect(swapsOf(wood)).toEqual({ 'class.feature.weapon-mastery.weapons': 1 });
  });
});

describe('withRestChoices', () => {
  const cleric = makeBuild({ level: 1, class: ref('class', 'cleric'), abilities, choices: { 'class.spells': [spell('bless'), spell('cure-wounds')] } });

  it('replaces the prepared spells on the sheet, the build stays', () => {
    const effective = withRestChoices(cleric, { 'class.spells': [spell('guiding-bolt'), spell('shield-of-faith')] }, srd);
    // Level 1 prepares four spells: the two new ones, filled up from the build
    expect(deriveCharacterSheet(effective, srd).spellcasting?.preparedList).toEqual([spell('guiding-bolt'), spell('shield-of-faith'), spell('bless'), spell('cure-wounds')]);
    const full = withRestChoices(cleric, { 'class.spells': [spell('guiding-bolt'), spell('shield-of-faith'), spell('sanctuary'), spell('command')] }, srd);
    expect(deriveCharacterSheet(full, srd).spellcasting?.preparedList).not.toContain(spell('bless'));
    expect(cleric.choices['class.spells']).toEqual([spell('bless'), spell('cure-wounds')]);
  });

  it('fills a short override from the build and ignores invalid values and slots', () => {
    const effective = withRestChoices(cleric, { 'class.spells': [spell('fireball'), spell('guiding-bolt')], 'class.skills': ['arcana'] }, srd);
    expect(effective.choices['class.spells']).toEqual([spell('guiding-bolt'), spell('bless'), spell('cure-wounds')]);
    expect(effective.choices['class.skills']).toEqual(cleric.choices['class.skills']);
  });

  it('returns the build itself without overrides', () => {
    expect(withRestChoices(cleric, undefined, srd)).toBe(cleric);
    expect(withRestChoices(cleric, {}, srd)).toBe(cleric);
  });

  it('High Elf: the replacement cantrip joins the species group', () => {
    const high = makeBuild({
      level: 1,
      class: ref('class', 'fighter'),
      species: ref('species', 'elf'),
      abilities,
      choices: { 'species.option.elven-lineage': ['high-elf'], 'species.spellcasting-ability': ['int'] },
    });
    expect(deriveCharacterSheet(high, srd).spellGroups[0]?.cantrips).toEqual([spell('prestidigitation')]);
    const swapped = withRestChoices(high, { [speciesCantripId('elven-lineage')]: [spell('fire-bolt')] }, srd);
    expect(deriveCharacterSheet(swapped, srd).spellGroups[0]?.cantrips).toEqual([spell('fire-bolt')]);
    // A cantrip from another list is ignored
    const invalid = withRestChoices(high, { [speciesCantripId('elven-lineage')]: [spell('guidance')] }, srd);
    expect(deriveCharacterSheet(invalid, srd).spellGroups[0]?.cantrips).toEqual([spell('prestidigitation')]);
  });
});

describe('restChanges and restOverride', () => {
  it('counts new picks', () => {
    expect(restChanges(['a', 'b'], ['b', 'c'])).toBe(1);
    expect(restChanges(['a', 'b'], ['a'])).toBe(0);
  });

  it('stores nothing for the build picks in another order', () => {
    expect(restOverride(['a', 'b'], ['b', 'a'])).toBeNull();
    expect(restOverride(['a', 'b'], ['a', 'c'])).toEqual(['a', 'c']);
  });
});
