import { describe, expect, it } from 'vitest';
import { createRulesContent } from '../../rules/srd521/content';
import { loadSrdSources, makeBuild, ref } from '../../rules/srd521/__tests__/fixtures';
import { deriveCharacterSheet } from '../../rules/srd521/derive';
import { emptyPlayState, playLimits, parsePlayState } from '../state';
import { castOptions, castWith, castingStats, distinctStats, itemChargesKey, itemSpellGrants, spellbookEntries } from '../spellbook';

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
    const limits = playLimits(withItems, content);
    expect(limits.uses.find((use) => use.key === itemChargesKey(staff.ref))).toMatchObject({ max: 10, recharge: 'long' });
    const fireball = spellbookEntries(withItems, content, grants).find((entry) => entry.ref === ref('spell', 'fireball'))!;
    expect(fireball.always).toBe(true);
    const options = castOptions(fireball, emptyPlayState(), limits);
    // Level 3 Wizards have no level 3 slots: only the staff's charges
    expect(options).toEqual([{ kind: 'item', key: itemChargesKey(staff.ref), item: staff.ref, cost: 3, left: 10, level: 3 }]);
    const after = castWith(emptyPlayState(), limits, options[0]);
    expect(after.spentUses[itemChargesKey(staff.ref)]).toBe(3);
    expect(parsePlayState(after)).toEqual(after);
  });
});
