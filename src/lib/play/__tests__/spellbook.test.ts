import { describe, expect, it } from 'vitest';
import { createRulesContent } from '../../rules/srd521/content';
import { loadSrdSources, makeBuild, ref } from '../../rules/srd521/__tests__/fixtures';
import { deriveCharacterSheet } from '../../rules/srd521/derive';
import { emptyPlayState, playLimits, parsePlayState } from '../state';
import { castableNow, castChoices, castOptions, castWayOf, castWith, castingStats, distinctStats, itemChargesKey, itemSpellGrants, isUnprepared, mainChoice, optionFor, parseCastWay, slotLevels, spellbookEntries, usesSlots } from '../spellbook';

const staff = {
  kind: 'item' as const,
  ref: 'campaign:01a25000-0000-7000-8000-000000000001@1',
  name: { en: 'Staff of Embers' },
  description: { en: '' },
  data: { cost: 100, weight: 4, use: { category: 'focus', slots: ['mainHand'] }, charges: { max: 10, recharge: 'long' }, spells: [{ spell: 'fireball', charges: 3 }, { spell: 'light', atWill: true }] },
};
const content = createRulesContent([...loadSrdSources(), staff]);
const abilities = { method: 'standard-array' as const, base: { str: 8, dex: 14, con: 13, int: 15, wis: 12, cha: 10 } };

describe('spellbook model', () => {
  const wizard = makeBuild({ level: 3, class: ref('class', 'wizard'), abilities, choices: { 'class.spellbook': ['magic-missile', 'shield', 'sleep', 'detect-magic', 'mage-armor', 'burning-hands', 'web'].map((slug) => ref('spell', slug)), 'class.spells': ['magic-missile', 'shield', 'sleep', 'web'].map((slug) => ref('spell', slug)) } });
  const sheet = deriveCharacterSheet(wizard, content);

  it('lists every spell once with its sources', () => {
    const entries = spellbookEntries(sheet, content);
    const missile = entries.find((entry) => entry.ref === ref('spell', 'magic-missile'));
    expect(missile).toMatchObject({ prepared: true, bookOnly: false, always: false });
    expect(missile?.sources.map((source) => source.origin).sort()).toEqual(['book', 'prepared']);
    expect(entries.find((entry) => entry.ref === ref('spell', 'mage-armor'))?.bookOnly).toBe(true);
    expect(distinctStats(castingStats(sheet))).toHaveLength(1);
  });

  it('casts item spells at will or for charges only while the item is held', () => {
    const carried = [{ item: staff.ref, quantity: 1 }];
    expect(itemSpellGrants(carried, {}, content)).toEqual([]);
    const grants = itemSpellGrants(carried, { mainHand: { ref: staff.ref } }, content);
    expect(grants.map((grant) => grant.spell)).toEqual([ref('spell', 'fireball'), ref('spell', 'light')]);
    const withItems = { ...sheet, carried };
    const limits = playLimits(withItems, content, null);
    expect(limits.uses.find((use) => use.key === itemChargesKey(staff.ref))).toMatchObject({ max: 10, recharge: 'long' });
    const fireball = spellbookEntries(withItems, content, grants).find((entry) => entry.ref === ref('spell', 'fireball'))!;
    // It costs charges, so it is no prepared spell
    expect(fireball.always).toBe(false);
    const options = castOptions(fireball, emptyPlayState(), limits);
    // Level 3 Wizards have no level 3 slots: only the staff's charges
    expect(options).toEqual([{ kind: 'item', key: itemChargesKey(staff.ref), item: staff.ref, cost: 3, left: 10, level: 3 }]);
    const after = castWith(emptyPlayState(), limits, options[0]);
    expect(after.spentUses[itemChargesKey(staff.ref)]).toBe(3);
    expect(parsePlayState(after)).toEqual(after);
  });

  it('keeps used up ways in the choices, greyed out, so the caster picks the level', () => {
    const limits = playLimits(sheet, content, null);
    const missile = spellbookEntries(sheet, content).find((entry) => entry.ref === ref('spell', 'magic-missile'))!;
    // Level 3 Wizard: 4 level 1 slots and 2 level 2 slots; all level 1 slots spent
    const state = { ...emptyPlayState(), spentSlots: [4, 0, 0, 0, 0, 0, 0, 0, 0] };
    expect(castChoices(missile, state, limits)).toEqual([
      { option: { kind: 'slot', level: 1, left: 0 }, usable: false },
      { option: { kind: 'slot', level: 2, left: 2 }, usable: true },
    ]);
    expect(castOptions(missile, state, limits)).toEqual([{ kind: 'slot', level: 2, left: 2 }]);
    // Spells only in the spellbook have no way at all
    const armor = spellbookEntries(sheet, content).find((entry) => entry.ref === ref('spell', 'mage-armor'))!;
    expect(castChoices(armor, emptyPlayState(), limits)).toEqual([]);
  });

  it('casts a Ritual without a slot: any prepared one, and a Wizard also from the spellbook', () => {
    const druid = deriveCharacterSheet(makeBuild({ level: 1, class: ref('class', 'druid'), abilities }), content);
    const druidLimits = playLimits(druid, content, null);
    const animals = spellbookEntries(druid, content).find((entry) => entry.ref === ref('spell', 'speak-with-animals'))!;
    // Always prepared (Druidic), so with a slot or as a Ritual
    expect(animals).toMatchObject({ always: true, ritual: true });
    const [ritual, slot] = castChoices(animals, emptyPlayState(), druidLimits).map(({ option }) => option);
    expect(ritual).toEqual({ kind: 'ritual', level: 1 });
    expect(slot).toMatchObject({ kind: 'slot', level: 1 });
    expect(castWith(emptyPlayState(), druidLimits, ritual)).toEqual(emptyPlayState());
    // Where a cast has to happen at once (fights, repairs) it is no way
    expect(castOptions(animals, emptyPlayState(), druidLimits)).toEqual([slot]);
    const detect = spellbookEntries(sheet, content).find((entry) => entry.ref === ref('spell', 'detect-magic'))!;
    expect(detect).toMatchObject({ bookOnly: true, ritual: true });
    expect(castChoices(detect, emptyPlayState(), playLimits(sheet, content, null))).toEqual([{ option: { kind: 'ritual', level: 1 }, usable: true }]);
    // An item's spell is not prepared
    const grant = [{ item: staff.ref, spell: ref('spell', 'alarm'), atWill: false, charges: 1, level: null }];
    expect(spellbookEntries(sheet, content, grant).find((entry) => entry.ref === ref('spell', 'alarm'))?.ritual).toBe(false);
  });

  it('casts a spell of the spellbook through an item for its charges only, until it is prepared', () => {
    const wand = ref('item', 'wand-of-magic-missiles');
    const at = (level: number, charges: number) => ({ level, cost: charges });
    const waysOf = (build: Parameters<typeof makeBuild>[0], slug: string, item = wand) => {
      const carried = [{ item, quantity: 1 }];
      const held = { ...deriveCharacterSheet(makeBuild({ abilities, ...build }), content), carried };
      const grants = [...itemSpellGrants(carried, { mainHand: { ref: item } }, content), ...(slug === 'detect-magic' ? [{ item, spell: ref('spell', slug), atWill: false, charges: 1, level: null }] : [])];
      const entry = spellbookEntries(held, content, grants).find(({ ref: own }) => own === ref('spell', slug))!;
      return { entry, kinds: castChoices(entry, emptyPlayState(), playLimits(held, content, null)).map(({ option }) => option) };
    };
    const book = ['magic-missile', 'shield', 'detect-magic', 'mage-armor', 'fireball'].map((slug) => ref('spell', slug));
    const wizardWith = (...prepared: string[]) => ({ level: 5, class: ref('class', 'wizard'), choices: { 'class.spellbook': book, 'class.spells': prepared.map((slug) => ref('spell', slug)) } });

    const missile = waysOf(wizardWith('shield'), 'magic-missile');
    expect(missile.entry).toMatchObject({ prepared: false, always: false, bookOnly: false });
    expect(missile.kinds.map(({ kind }) => kind)).toEqual(missile.kinds.map(() => 'item'));
    expect(missile.kinds[0]).toMatchObject(at(1, 1));
    expect(isUnprepared(missile.entry)).toBe(true);
    expect(usesSlots(missile.entry)).toBe(false);
    // Prepared: slots too, and nothing left to prepare
    const ready = waysOf(wizardWith('magic-missile'), 'magic-missile');
    expect(ready.kinds.filter(({ kind }) => kind === 'slot').map(({ level }) => level)).toEqual([1, 2, 3]);
    expect(isUnprepared(ready.entry)).toBe(false);
    expect(usesSlots(ready.entry)).toBe(true);

    // Another item, at the level of its own
    const fireball = waysOf(wizardWith('shield'), 'fireball', staff.ref);
    expect(fireball.kinds).toEqual([{ kind: 'item', key: itemChargesKey(staff.ref), item: staff.ref, cost: 3, left: 10, level: 3 }]);
    // A Ritual of the spellbook needs no preparation, with the item or without
    expect(waysOf(wizardWith('shield'), 'detect-magic').kinds.map(({ kind }) => kind)).toEqual(['ritual', 'item']);

    // What another class has prepared is cast with the shared slots
    const both = (sorcerer: string[]) => ({ ...wizardWith('shield'), multiclass: [{ class: ref('class', 'sorcerer'), level: 2 }], choices: { ...wizardWith('shield').choices, 'mc.sorcerer.spells': sorcerer.map((slug) => ref('spell', slug)) } });
    expect(waysOf(both(['magic-missile']), 'magic-missile').kinds.some(({ kind }) => kind === 'slot')).toBe(true);
    expect(waysOf(both(['burning-hands']), 'magic-missile').kinds.some(({ kind }) => kind === 'slot')).toBe(false);
  });

  it('finds exactly the chosen way, never a higher level in its place', () => {
    const limits = playLimits(sheet, content, null);
    const missile = spellbookEntries(sheet, content).find((entry) => entry.ref === ref('spell', 'magic-missile'))!;
    const level1 = castWayOf({ kind: 'slot', level: 1, left: 4 });
    expect(level1).toEqual({ kind: 'slot', level: 1 });
    expect(optionFor(castOptions(missile, emptyPlayState(), limits), level1)).toEqual({ kind: 'slot', level: 1, left: 4 });
    const spent = { ...emptyPlayState(), spentSlots: [4, 0, 0, 0, 0, 0, 0, 0, 0] };
    expect(optionFor(castOptions(missile, spent, limits), level1)).toBeNull();
    expect(castWayOf({ kind: 'item', key: 'item:staff', item: staff.ref, cost: 3, left: 10, level: 3 })).toEqual({ kind: 'item', level: 3, ref: 'item:staff' });
    expect(castWayOf({ kind: 'at-will', item: staff.ref, level: 0 })).toEqual({ kind: 'at-will', level: 0, ref: staff.ref });
  });

  it('offers the first way that is left: an empty item or a used free cast never hides a slot', () => {
    const free = { option: { kind: 'free' as const, key: 'free:x', level: 1, left: 0 }, usable: false };
    const item = { option: { kind: 'item' as const, key: 'item:staff', item: staff.ref, cost: 3, left: 0, level: 1 }, usable: false };
    const slot = (level: number, usable = true) => ({ option: { kind: 'slot' as const, level, left: usable ? 1 : 0 }, usable });
    const left = <T extends { usable: boolean }>(choice: T) => ({ ...choice, usable: true });
    for (const spent of [[item], [free], [free, item]]) {
      expect(mainChoice([...spent, slot(1), slot(2)])).toEqual(slot(1));
      expect(castableNow([...spent, slot(1)])).toBe(true);
      expect(mainChoice(spent)?.usable).toBe(false);
      expect(castableNow(spent)).toBe(false);
    }
    expect(mainChoice([free, left(item), slot(1)])).toEqual(left(item));
    // A higher slot is never spent unasked, but a fight may ask for it
    expect(mainChoice([item, slot(1, false), slot(2)])).toEqual(slot(1, false));
    expect(castableNow([item, slot(1, false), slot(2)])).toBe(true);
    expect(castableNow([{ option: { kind: 'ritual', level: 1 }, usable: true }, slot(1, false)])).toBe(false);
    expect(mainChoice([])).toBeNull();
  });

  it('parses stored ways strictly', () => {
    expect(parseCastWay({ kind: 'slot', level: 2 })).toEqual({ kind: 'slot', level: 2 });
    expect(parseCastWay({ kind: 'free', level: 1, ref: 'free:hunters-mark' })).toEqual({ kind: 'free', level: 1, ref: 'free:hunters-mark' });
    expect(parseCastWay({ kind: 'slot', level: 2, left: 1 })).toBeNull();
    expect(parseCastWay({ kind: 'scroll', level: 2 })).toBeNull();
    expect(parseCastWay({ kind: 'slot', level: 10 })).toBeNull();
    expect(parseCastWay({ kind: 'item', level: 3, ref: '' })).toBeNull();
    expect(parseCastWay('slot')).toBeNull();
  });
});

describe('spell levels with slots', () => {
  it('names the levels a character can cast with, Pact Magic included', () => {
    expect(slotLevels({ slots: [4, 2, 0, 0], pact: null })).toEqual([1, 2]);
    expect(slotLevels({ slots: [0, 0, 0, 0], pact: { count: 2, level: 3 } })).toEqual([3]);
    expect(slotLevels({ slots: [4, 0, 0], pact: { count: 1, level: 1 } })).toEqual([1]);
    expect(slotLevels({ slots: [0, 0, 0], pact: null })).toEqual([]);
  });
});
