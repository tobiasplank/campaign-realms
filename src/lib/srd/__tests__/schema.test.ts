/** Field names of schema problems shown to users (audit fix plan WP-10). */
import { describe, expect, it } from 'vitest';
import { parseContentData, problemFields } from '../schema';

describe('problemFields', () => {
  it('names each field once and leaves the English problem text out', () => {
    const problems = ['data.speed.walk: not an integer in 0..1000', 'data.name: missing language de', 'data.name: not a localized text'];
    expect(problemFields(problems)).toBe('data.speed.walk, data.name');
  });

  it('stops after the limit', () => {
    expect(problemFields(['a: x', 'b: x', 'c: x'], 2)).toBe('a, b');
  });
});

describe('repair power of spells (plan 20261215_plan_play_streams_and_casting.md, phase R)', () => {
  const spell = {
    level: 2,
    school: 'transmutation',
    classes: ['wizard'],
    castingTime: { en: '1 minute' },
    ritual: false,
    range: { en: 'Touch' },
    components: ['V', 'S'],
    concentration: false,
    duration: { en: 'Instantaneous' },
  };

  it('accepts spells with and without a repair power', () => {
    expect(parseContentData('spell', spell)).toEqual(spell);
    const strong = { ...spell, repair: { stages: 3, aboveDefault: false, broken: true } };
    expect(parseContentData('spell', strong)).toEqual(strong);
  });

  it('rejects powers out of range, with wrong types or unknown keys', () => {
    expect(parseContentData('spell', { ...spell, repair: { stages: 0, aboveDefault: false, broken: false } })).toBeNull();
    expect(parseContentData('spell', { ...spell, repair: { stages: 6, aboveDefault: false, broken: false } })).toBeNull();
    expect(parseContentData('spell', { ...spell, repair: { stages: 1, aboveDefault: 'yes', broken: false } })).toBeNull();
    expect(parseContentData('spell', { ...spell, repair: { stages: 1, aboveDefault: false } })).toBeNull();
    expect(parseContentData('spell', { ...spell, repair: { stages: 1, aboveDefault: false, broken: false, extra: 1 } })).toBeNull();
    expect(parseContentData('spell', { ...spell, repair: 2 })).toBeNull();
  });
});

describe('magic item mechanics (plan 20261217_plan_srd_magic_items.md, M2)', () => {
  const weapon = { category: 'simple', range: 'melee', damage: { dice: '1d4', type: 'piercing' }, properties: ['finesse', 'light'], mastery: 'nick' };
  const magic = { rarity: 'rare', attunement: false };

  it('accepts a base and bonuses', () => {
    const blade = { weapon, base: 'dagger', bonus: { weapon: 2 }, magic };
    expect(parseContentData('item', blade)).toEqual(blade);
    const ring = { bonus: { armorClass: 1 }, use: { category: 'gear', slots: ['ringLeft', 'ringRight'] }, magic };
    expect(parseContentData('item', ring)).toEqual(ring);
  });

  it('rejects bases without weapon or armor data and bonuses out of range or of the wrong kind', () => {
    expect(parseContentData('item', { base: 'dagger', magic })).toBeNull();
    expect(parseContentData('item', { weapon, base: 'Dagger!', magic })).toBeNull();
    expect(parseContentData('item', { weapon, bonus: { weapon: 0 }, magic })).toBeNull();
    expect(parseContentData('item', { weapon, bonus: { weapon: 6 }, magic })).toBeNull();
    expect(parseContentData('item', { weapon, bonus: {}, magic })).toBeNull();
    expect(parseContentData('item', { weapon, bonus: { weapon: 1, initiative: 1 }, magic })).toBeNull();
    expect(parseContentData('item', { bonus: { weapon: 1 }, magic })).toBeNull();
  });

  it('accepts saving throw, spell and unarmored bonuses and rejects them out of range', () => {
    const robe = { bonus: { unarmoredBase: 15, spellAttack: 2, spellDc: 2 }, magic };
    expect(parseContentData('item', robe)).toEqual(robe);
    const bracers = { bonus: { armorClass: 2, unarmored: true, saves: 1 }, magic };
    expect(parseContentData('item', bracers)).toEqual(bracers);
    expect(parseContentData('item', { bonus: { unarmored: true }, magic })).toBeNull();
    expect(parseContentData('item', { bonus: { armorClass: 2, unarmored: false }, magic })).toBeNull();
    expect(parseContentData('item', { bonus: { unarmoredBase: 10 }, magic })).toBeNull();
    expect(parseContentData('item', { bonus: { unarmoredBase: 21 }, magic })).toBeNull();
    expect(parseContentData('item', { bonus: { saves: 6 }, magic })).toBeNull();
    expect(parseContentData('item', { bonus: { spellDc: 0 }, magic })).toBeNull();
  });

  it('accepts doses and cured conditions of consumables', () => {
    const ointment = { use: { category: 'consumable', consume: { verb: 'apply', heal: '2d8+2', doses: '1d4+1', cures: ['poisoned'] } } };
    expect(parseContentData('item', ointment)).toEqual(ointment);
    const consume = (extra: object) => ({ use: { category: 'consumable', consume: { verb: 'apply', ...extra } } });
    expect(parseContentData('item', consume({ doses: 'three' }))).toBeNull();
    expect(parseContentData('item', consume({ cures: [] }))).toBeNull();
    expect(parseContentData('item', consume({ cures: ['poisoned', 'poisoned'] }))).toBeNull();
    expect(parseContentData('item', consume({ cures: ['exhaustion'] }))).toBeNull();
    expect(parseContentData('item', consume({ cures: ['sleepy'] }))).toBeNull();
  });

  it('checks the sheet use of an item', () => {
    const potion = { use: { category: 'consumable', consume: { verb: 'drink', heal: '4d4+4' } } };
    expect(parseContentData('item', potion)).toEqual(potion);
    const lantern = { use: { category: 'light', slots: ['mainHand', 'belt'], light: { hours: 6, fuel: 'srd:item:oil' } } };
    expect(parseContentData('item', lantern)).toEqual(lantern);
    expect(parseContentData('item', { use: { category: 'potion' } })).toBeNull();
    expect(parseContentData('item', { use: { slots: ['tail'] } })).toBeNull();
    expect(parseContentData('item', { use: { slots: ['belt', 'belt'] } })).toBeNull();
    expect(parseContentData('item', { use: { consume: { verb: 'drink', heal: 'lots' } } })).toBeNull();
    expect(parseContentData('item', { use: { consume: { verb: 'drink', extra: true } } })).toBeNull();
    expect(parseContentData('item', { use: { light: { hours: 6, fuel: 'oil' } } })).toBeNull();
    expect(parseContentData('item', { use: { container: { capacity: -1 } } })).toBeNull();
    expect(parseContentData('item', { use: { nourish: {} } })).toBeNull();
    expect(parseContentData('item', { use: { length: 30, color: 'red' } })).toBeNull();
  });
});

describe('charges and spells of magic items (plan 20261217_plan_srd_magic_items.md, M2)', () => {
  const wand = { charges: { max: 7, recharge: 'long', regain: '1d6+1' }, spells: [{ spell: 'fireball', charges: 1, level: 3 }], spellSaveDc: 15 };

  it('accepts regained charges, a fixed save DC and several costs of one spell', () => {
    expect(parseContentData('item', wand)).toEqual(wand);
    const cube = { charges: { max: 3, recharge: 'long', regain: '1d3' }, spells: [{ spell: 'gate', charges: 1 }, { spell: 'gate', charges: 2, level: 9 }] };
    expect(parseContentData('item', cube)).toEqual(cube);
    expect(parseContentData('item', { ...wand, charges: { max: 5, recharge: 'long', regain: '1' } })).not.toBeNull();
  });

  it('rejects bad regains, DCs out of range or without spells and unknown keys', () => {
    expect(parseContentData('item', { ...wand, charges: { max: 7, recharge: 'long', regain: 'some' } })).toBeNull();
    expect(parseContentData('item', { ...wand, charges: { max: 7, recharge: 'long', regain: '1d7' } })).toBeNull();
    expect(parseContentData('item', { ...wand, charges: { max: 7, recharge: 'long', extra: 1 } })).toBeNull();
    expect(parseContentData('item', { ...wand, spellSaveDc: 7 })).toBeNull();
    expect(parseContentData('item', { ...wand, spellSaveDc: 31 })).toBeNull();
    expect(parseContentData('item', { charges: wand.charges, spellSaveDc: 15 })).toBeNull();
    expect(parseContentData('item', { ...wand, spells: [{ spell: 'fireball', charges: 1, dc: 15 }] })).toBeNull();
  });
});
