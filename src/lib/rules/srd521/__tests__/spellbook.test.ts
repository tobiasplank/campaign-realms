import { describe, expect, it } from 'vitest';
import { levelUpChanges } from '../advancement.ts';
import { resolveBuild } from '../choices.ts';
import { deriveCharacterSheet } from '../derive.ts';
import { restSwapSlots, withRestChoices } from '../restChoices.ts';
import { blockingSource, takenOptions } from '../sources.ts';
import { copyCost, copySpell, spellbookClasses } from '../spellbook.ts';
import { validateCharacterBuild } from '../validate.ts';
import { makeBuild, ref, srd } from './fixtures.ts';

const spell = (slug: string) => ref('spell', slug);
const book = ['magic-missile', 'shield', 'sleep', 'detect-magic', 'mage-armor', 'burning-hands'].map(spell);
const wizard = (level: number, choices: Record<string, string[]> = {}) => makeBuild({ level, class: ref('class', 'wizard'), choices });

describe('wizard spellbook', () => {
  it('holds six spells at level 1 and two more per level, of the levels with slots', () => {
    const slotOf = (level: number) => resolveBuild(wizard(level), srd).slots.find((slot) => slot.id === 'class.spellbook');
    expect(slotOf(1)).toMatchObject({ kind: 'spellbook', count: 6, maxSpellLevel: 1 });
    expect(slotOf(1)?.options).not.toContain(spell('misty-step'));
    expect(slotOf(3)).toMatchObject({ count: 10, maxSpellLevel: 2 });
    expect(slotOf(3)?.options).toContain(spell('misty-step'));
  });

  it('prepares only spells of the spellbook', () => {
    const resolved = resolveBuild(wizard(1, { 'class.spellbook': book, 'class.spells': [spell('magic-missile'), spell('fireball'), spell('alarm')] }), srd);
    expect(resolved.slots.find((slot) => slot.id === 'class.spells')?.options).toEqual(expect.arrayContaining(book));
    expect(resolved.slots.find((slot) => slot.id === 'class.spells')?.options).toHaveLength(6);
    expect(resolved.picks.get('class.spells')).toEqual([spell('magic-missile')]);
  });

  it('prepares from the whole list while the spellbook is empty (characters from before it)', () => {
    const resolved = resolveBuild(wizard(1, { 'class.spells': [spell('alarm')] }), srd);
    expect(resolved.picks.get('class.spells')).toEqual([spell('alarm')]);
    expect(validateCharacterBuild(wizard(1, { 'class.spells': [spell('alarm')] }), srd).map((issue) => `${issue.code}@${issue.path}`)).toContain('choice.incomplete@class.spellbook');
  });

  it('shows the spellbook on the sheet; a spell may be in the book and prepared', () => {
    const sheet = deriveCharacterSheet(wizard(1, { 'class.spellbook': book, 'class.spells': book.slice(0, 4) }), srd);
    expect(sheet.spellcasting?.spellbook).toEqual(book);
    expect(sheet.spellcasting?.preparedList).toEqual(book.slice(0, 4));
    expect(validateCharacterBuild(wizard(1, { 'class.spellbook': book, 'class.spells': book.slice(0, 4) }), srd).filter((issue) => issue.code === 'spell.already-known')).toEqual([]);
  });

  it('swaps prepared spells after a long rest only within the spellbook', () => {
    const resolved = resolveBuild(wizard(1, { 'class.spellbook': book, 'class.spells': book.slice(0, 4) }), srd);
    expect(restSwapSlots(resolved, srd).find((swap) => swap.slot.id === 'class.spells')?.slot.options).toHaveLength(6);
  });

  it('a level up adds two spellbook picks', () => {
    const before = wizard(1, { 'class.spellbook': book });
    const changes = levelUpChanges(srd, before, { ...before, level: 2 });
    expect(changes.slots.find((entry) => entry.slot.id === 'class.spellbook')).toMatchObject({ added: 2, isNew: false });
  });

  it('other prepared casters have no spellbook', () => {
    expect(deriveCharacterSheet(makeBuild({ level: 1, class: ref('class', 'cleric') }), srd).spellcasting?.spellbook).toBeUndefined();
  });
});

describe('copying spells into the spellbook', () => {
  const base = wizard(3, { 'class.spellbook': [...book, spell('misty-step'), spell('web'), spell('alarm'), spell('blur')] });

  it('offers wizard spells of levels with slots that are not in the book yet', () => {
    const [entry] = spellbookClasses(resolveBuild(base, srd));
    expect(entry?.prefix).toBe('class');
    expect(entry?.candidates).toContain(spell('invisibility'));
    expect(entry?.candidates).not.toContain(spell('fireball'));
    expect(entry?.candidates).not.toContain(spell('magic-missile'));
    expect(copyCost(2)).toEqual({ hours: 4, gp: 100 });
  });

  it('adds the copy to the book and to the spells the wizard may prepare', () => {
    const copied = copySpell(base, srd, 'class', spell('invisibility'));
    expect(copied?.choices['class.spellbook.copied']).toEqual([spell('invisibility')]);
    const resolved = resolveBuild(copied!, srd);
    expect(resolved.slots.find((slot) => slot.id === 'class.spellbook.copied')).toMatchObject({ kind: 'spellbook-copy', count: 1 });
    expect(resolved.slots.find((slot) => slot.id === 'class.spells')?.options).toContain(spell('invisibility'));
    expect(deriveCharacterSheet(copied!, srd).spellcasting?.spellbook).toContain(spell('invisibility'));
    expect(validateCharacterBuild(copied!, srd).filter((issue) => issue.path.startsWith('class.spellbook'))).toEqual([]);
  });

  it('does not offer a copied spell again for the picks of a new level', () => {
    const copied = copySpell(base, srd, 'class', spell('invisibility'))!;
    const resolved = resolveBuild({ ...copied, level: 4 }, srd);
    const taken = takenOptions(resolved, srd);
    const slot = (id: string) => resolved.slots.find((entry) => entry.id === id)!;
    expect(blockingSource(taken, slot('class.spellbook'), spell('invisibility'))).toEqual({ kind: 'slot', slotId: 'class.spellbook.copied' });
    expect(blockingSource(taken, slot('class.spellbook'), spell('fly'))).toBeNull();
    // The copy may be prepared like every spell of the book
    expect(blockingSource(taken, slot('class.spells'), spell('invisibility'))).toBeNull();
  });

  it('keeps a spell in the book that is no longer prepared, and prepares a new one from it', () => {
    const copied = copySpell({ ...base, choices: { ...base.choices, 'class.spells': book } }, srd, 'class', spell('invisibility'))!;
    const effective = withRestChoices(copied, { 'class.spells': [...book.slice(1), spell('invisibility')] }, srd);
    const { spellcasting } = deriveCharacterSheet(effective, srd);
    expect(spellcasting?.preparedList).toEqual([...book.slice(1), spell('invisibility')]);
    expect(spellcasting?.spellbook).toEqual([...base.choices['class.spellbook'], spell('invisibility')]);
    // A new level: its two spells join the book, the one prepared with it is prepared at once
    const leveled = { ...copied, level: 4, choices: { ...copied.choices, 'class.spellbook': [...copied.choices['class.spellbook'], spell('scorching-ray'), spell('knock')], 'class.spells': [...book, spell('knock')] } };
    const next = deriveCharacterSheet(withRestChoices(leveled, { 'class.spells': [...book.slice(1), spell('invisibility')] }, srd), srd).spellcasting;
    expect(next?.preparedList).toEqual([...book.slice(1), spell('invisibility'), spell('knock')]);
    expect(next?.spellbook).toHaveLength(13);
  });

  it('refuses spells already in the book, of other lists or of levels without slots', () => {
    expect(copySpell(base, srd, 'class', spell('magic-missile'))).toBeNull();
    expect(copySpell(base, srd, 'class', spell('cure-wounds'))).toBeNull();
    expect(copySpell(base, srd, 'class', spell('fireball'))).toBeNull();
    expect(copySpell(base, srd, 'mc.wizard', spell('invisibility'))).toBeNull();
  });

  it('ignores stored copies that are not valid (a level without slots, a duplicate of the book)', () => {
    const stored = { ...base, choices: { ...base.choices, 'class.spellbook.copied': [spell('fireball'), spell('magic-missile'), spell('invisibility')] } };
    const resolved = resolveBuild(stored, srd);
    expect(resolved.picks.get('class.spellbook.copied')).toEqual([spell('invisibility')]);
  });
});
