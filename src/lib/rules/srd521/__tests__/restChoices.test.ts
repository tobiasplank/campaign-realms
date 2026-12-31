import { describe, expect, it } from 'vitest';
import { resolveBuild } from '../choices.ts';
import { deriveCharacterSheet } from '../derive.ts';
import { changedAtRest, draftPicks, filledPicks, picksAtRest, picksToKeep, restChanges, restOverride, restSwapSlots, speciesCantripId, withRestChoices } from '../restChoices.ts';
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

describe('short rest swaps (Memorize Spell)', () => {
  const book = ['magic-missile', 'shield', 'sleep', 'detect-magic', 'mage-armor', 'burning-hands', 'misty-step', 'web', 'fireball', 'counterspell'].map(spell);
  const wizard = (level: number) => makeBuild({ level, class: ref('class', 'wizard'), abilities, choices: { 'class.spellbook': book } });
  const short = (build: ReturnType<typeof makeBuild>) => Object.fromEntries(restSwapSlots(resolveBuild(build, srd), srd, 'short').map((swap) => [swap.slot.id, swap.limit]));
  const long = (build: ReturnType<typeof makeBuild>) => Object.fromEntries(restSwapSlots(resolveBuild(build, srd), srd, 'long').map((swap) => [swap.slot.id, swap.limit]));

  it('wizard below level 5: nothing after a short rest', () => {
    expect(short(wizard(4))).toEqual({});
  });

  it('wizard from level 5: one prepared spell after a short rest, any after a long rest', () => {
    expect(short(wizard(5))).toEqual({ 'class.spells': 1 });
    expect(long(wizard(5))).toEqual({ 'class.spells': null, 'class.cantrips': 1 });
  });

  it('counts the class level, not the character level', () => {
    const multi = makeBuild({ level: 5, class: ref('class', 'fighter'), abilities, multiclass: [{ class: ref('class', 'wizard'), level: 4 }] });
    expect(short(multi)).toEqual({});
  });

  it('cleric and High Elf: nothing after a short rest', () => {
    expect(short(makeBuild({ level: 5, class: ref('class', 'cleric'), abilities }))).toEqual({});
    const high = makeBuild({ level: 5, class: ref('class', 'fighter'), species: ref('species', 'elf'), abilities, choices: { 'species.option.elven-lineage': ['high-elf'] } });
    expect(short(high)).toEqual({});
  });

  it('overrides made after a short rest apply to the sheet', () => {
    const build = makeBuild({ level: 5, class: ref('class', 'wizard'), abilities, choices: { 'class.spellbook': book, 'class.spells': book.slice(0, 9) } });
    const effective = withRestChoices(build, { 'class.spells': [...book.slice(0, 8), spell('counterspell')] }, srd);
    expect(deriveCharacterSheet(effective, srd).spellcasting?.preparedList).toContain(spell('counterspell'));
  });
});

describe('withRestChoices', () => {
  const cleric = makeBuild({ level: 1, class: ref('class', 'cleric'), abilities, choices: { 'class.spells': [spell('bless'), spell('cure-wounds')] } });

  it('replaces the prepared spells on the sheet, the build stays', () => {
    const effective = withRestChoices(cleric, { 'class.spells': [spell('guiding-bolt'), spell('shield-of-faith')] }, srd);
    // Level 1 prepares four spells, the build left two places free: they stay free
    expect(deriveCharacterSheet(effective, srd).spellcasting?.preparedList).toEqual([spell('guiding-bolt'), spell('shield-of-faith')]);
    const full = withRestChoices(cleric, { 'class.spells': [spell('guiding-bolt'), spell('shield-of-faith'), spell('sanctuary'), spell('command')] }, srd);
    expect(deriveCharacterSheet(full, srd).spellcasting?.preparedList).not.toContain(spell('bless'));
    expect(cleric.choices['class.spells']).toEqual([spell('bless'), spell('cure-wounds')]);
  });

  it('fills a short override from the build and ignores invalid values and slots', () => {
    const effective = withRestChoices(cleric, { 'class.spells': [spell('fireball'), spell('guiding-bolt')], 'class.skills': ['arcana'] }, srd);
    expect(effective.choices['class.spells']).toEqual([spell('guiding-bolt'), spell('cure-wounds')]);
    expect(effective.choices['class.skills']).toEqual(cleric.choices['class.skills']);
  });

  it('leaves a spell put back out while places are free', () => {
    const effective = withRestChoices(cleric, { 'class.spells': [spell('cure-wounds'), spell('sanctuary')] }, srd);
    expect(effective.choices['class.spells']).toEqual([spell('cure-wounds'), spell('sanctuary')]);
  });

  it('takes in the spell a new level brought, not one replaced after a rest', () => {
    const four = ['bless', 'cure-wounds', 'command', 'sanctuary'].map(spell);
    const override = { 'class.spells': [...four.slice(0, 3), spell('guiding-bolt')] };
    const leveled = makeBuild({ level: 2, class: ref('class', 'cleric'), abilities, choices: { 'class.spells': [...four, spell('healing-word')] } });
    expect(withRestChoices(leveled, override, srd).choices['class.spells']).toEqual([...override['class.spells'], spell('healing-word')]);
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

describe('changedAtRest', () => {
  const cleric = makeBuild({ level: 1, class: ref('class', 'cleric'), abilities, choices: { 'class.spells': ['bless', 'cure-wounds', 'command', 'sanctuary'].map(spell) } });
  const swapsWith = (...picks: string[]) => restSwapSlots(resolveBuild(withRestChoices(cleric, picks.length > 0 ? { 'class.spells': picks.map(spell) } : undefined, srd), srd), srd);

  it('counts only what this rest changed, not the changes of an earlier one', () => {
    // An earlier rest put Guiding Bolt in; the window opens again and again without a change
    const earlier = ['bless', 'cure-wounds', 'command', 'guiding-bolt'];
    const atRest = picksAtRest(swapsWith(...earlier));
    expect(changedAtRest(atRest, swapsWith(...earlier))).toBe(false);
    expect(changedAtRest(atRest, swapsWith('bless', 'cure-wounds', 'healing-word', 'guiding-bolt'))).toBe(true);
    // Back to the picks of the sheet is a change of this rest as well
    expect(changedAtRest(atRest, swapsWith())).toBe(true);
    // There and back, whatever the order
    expect(changedAtRest(atRest, swapsWith('guiding-bolt', 'bless', 'command', 'cure-wounds'))).toBe(false);
    expect(changedAtRest(picksAtRest(swapsWith()), swapsWith())).toBe(false);
  });
});

describe('restChanges and restOverride', () => {
  it('counts new picks', () => {
    expect(restChanges(['a', 'b'], ['b', 'c'])).toBe(1);
    expect(restChanges(['a', 'b'], ['a'])).toBe(0);
    // Filling a place that was free replaces nothing
    expect(restChanges(['a', 'b'], ['a', 'b', 'c'], 3)).toBe(0);
    expect(restChanges(['a', 'b'], ['a', 'c', 'd'], 3)).toBe(1);
  });

  it('stores nothing for the build picks in another order', () => {
    expect(restOverride(['a', 'b'], ['b', 'a'])).toBeNull();
    expect(restOverride(['a', 'b'], ['a', 'c'])).toEqual(['a', 'c']);
  });
});

describe('filledPicks', () => {
  it('keeps an earlier pick in every free place, so what is chosen already counts', () => {
    expect(filledPicks(['c', 'd', 'x'], ['a', 'b', 'c', 'd'], 4)).toEqual(['c', 'd', 'x', 'a']);
    expect(filledPicks([], ['a', 'b'], 2)).toEqual(['a', 'b']);
  });

  it('changes nothing in a full slot and never goes past what was there', () => {
    expect(filledPicks(['x', 'b'], ['a', 'b'], 2)).toEqual(['x', 'b']);
    expect(filledPicks(['x'], ['a'], 4)).toEqual(['x']);
    expect(filledPicks(['b', 'x', 'y'], ['a', 'b'], 4)).toEqual(['b', 'x', 'y']);
  });
});

describe('draftPicks', () => {
  const draft = { picks: ['b'], stored: ['b', 'a'] };

  it('goes on while what it stored counts, in any order', () => {
    expect(draftPicks(draft, ['a', 'b'])).toEqual(['b']);
    expect(draftPicks(undefined, ['a', 'b'])).toBeNull();
  });

  it('is over once the list changed elsewhere, so the next pick starts from there', () => {
    expect(draftPicks(draft, ['b', 'x'])).toBeNull();
  });
});

describe('picksToKeep', () => {
  it('keeps what counts now, also when it was changed elsewhere since the rest', () => {
    // a was replaced by x elsewhere; b is taken out here and must come back, not a
    expect(filledPicks(['x'], picksToKeep(['x', 'b'], ['a', 'b'], null), 2)).toEqual(['x', 'b']);
  });

  it('never adds a change beyond the limit of the rest', () => {
    const before = ['a', 'b', 'c'];
    // One change allowed: a became d; then d and b are taken out and e chosen
    const stored = filledPicks(['c', 'e'], picksToKeep(['d', 'b', 'c'], before, 1), 3);
    expect(stored).toEqual(['c', 'e', 'b']);
    expect(restChanges(before, stored)).toBe(1);
  });
});
