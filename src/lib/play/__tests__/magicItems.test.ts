/**
 * Magic weapons and armor on the sheet (plan
 * documentation/20261217_plan_srd_magic_items.md, M2): base data, attack and
 * Armor Class bonuses, Weapon Mastery through the base weapon.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { resolveBuild } from '../../rules/srd521/choices';
import { deriveCharacterSheet } from '../../rules/srd521/derive';
import { srd } from '../../rules/srd521/__tests__/fixtures';
import { parsePremade, type PremadeRow } from '../../premade/premade';
import { weaponAttacks } from '../attacks';
import { wornArmor } from '../equipment';

const premades = JSON.parse(readFileSync(new URL('../../../data/premade/characters.json', import.meta.url), 'utf8')) as PremadeRow[];
// Human Fighter: Strength 17, Dexterity 14, Defense, Weapon Mastery with Greatsword, Longbow and Javelin
const fighter = parsePremade(premades.find((row) => row.slug === 'human-fighter')!)!.build;
const item = (slug: string) => `srd:item:${slug}`;
const carrying = (...slugs: string[]) => slugs.map((slug) => ({ item: item(slug), quantity: 1 }));

describe('magic item data', () => {
  it('copies the base weapon or armor and adds the bonus', () => {
    const sunBlade = srd.get('item', item('sun-blade'))!.data;
    expect(sunBlade).toMatchObject({ base: 'longsword', bonus: { weapon: 2 }, weapon: { damage: { dice: '1d8', type: 'radiant' }, versatileDice: '1d10' } });
    expect(sunBlade.weapon?.properties).toContain('finesse');
    expect(srd.get('item', item('shield-2'))!.data).toMatchObject({ base: 'shield', bonus: { armorClass: 2 }, armor: { training: 'shield' } });
    expect(srd.get('item', item('staff-of-striking'))!.data).toMatchObject({ base: 'quarterstaff', bonus: { weapon: 3 } });
    // Several possible bases: no weapon data
    expect(srd.get('item', item('flame-tongue'))!.data.weapon).toBeUndefined();
  });

  it('wears rings, cloaks and boots and drinks potions', () => {
    expect(srd.get('item', item('ring-of-protection'))!.data.use).toEqual({ category: 'gear', slots: ['ringLeft', 'ringRight'] });
    expect(srd.get('item', item('cloak-of-elvenkind'))!.data.use?.slots).toEqual(['cloak']);
    expect(srd.get('item', item('boots-of-speed'))!.data.use?.slots).toEqual(['feet']);
    expect(srd.get('item', item('potion-of-healing-greater'))!.data.use?.consume).toEqual({ verb: 'drink', heal: '4d4+4' });
    expect(srd.get('item', item('oil-of-sharpness'))!.data.use?.consume?.verb).toBe('apply');
    expect(srd.get('item', item('bag-of-holding'))!.data.use?.container).toEqual({ capacity: 500 });
  });
});

describe('magic weapons', () => {
  const sheet = deriveCharacterSheet(fighter, srd, { carried: carrying('sun-blade', 'dagger-of-venom', 'javelin-of-lightning') });
  const attacks = weaponAttacks(sheet, srd);
  const attack = (slug: string) => attacks.find((entry) => entry.ref === item(slug));

  it('adds the bonus to attack and damage rolls', () => {
    // Finesse: Strength +3, proficiency +2, magic +2
    expect(attack('sun-blade')).toMatchObject({ attackBonus: 7, damage: '1d8+5', versatile: '1d10+5', damageType: 'radiant', proficient: true });
    expect(attack('dagger-of-venom')).toMatchObject({ attackBonus: 6, damage: '1d4+4', damageType: 'piercing' });
    expect(attack('javelin-of-lightning')).toMatchObject({ attackBonus: 5, damage: '1d6+3' });
  });

  it('counts the Weapon Mastery chosen for the base weapon', () => {
    expect(attack('javelin-of-lightning')?.mastery).toBe('slow');
    expect(attack('sun-blade')?.mastery).toBeUndefined();
  });

  it('offers only kinds of weapons for Weapon Mastery, never magic weapons', () => {
    const slot = resolveBuild(fighter, srd).slots.find((entry) => entry.id === 'class.feature.weapon-mastery.weapons');
    expect(slot?.options).toContain(item('longsword'));
    expect(slot?.options).not.toContain(item('sun-blade'));
  });
});

describe('magic armor and worn items', () => {
  const carried = carrying('chain-mail', 'shield-2', 'ring-of-protection', 'cloak-of-protection');

  it('adds the bonus of a magic Shield, armor and worn items', () => {
    const worn = wornArmor({ chest: { ref: item('chain-mail') }, offHand: { ref: item('shield-2') }, ringLeft: { ref: item('ring-of-protection') }, cloak: { ref: item('cloak-of-protection') } }, (ref) => srd.get('item', ref));
    expect([...(worn.others ?? [])].sort()).toEqual([item('cloak-of-protection'), item('ring-of-protection')]);
    const sheet = deriveCharacterSheet(fighter, srd, { carried, worn });
    // Chain Mail 16, Defense 1, Shield +2 (2 + 2), Ring and Cloak of Protection 1 each
    expect(sheet.armorClass).toMatchObject({ value: 23, armor: item('chain-mail'), shield: item('shield-2') });
  });

  it('counts worn items only while worn', () => {
    const sheet = deriveCharacterSheet(fighter, srd, { carried });
    // The best combination of carried armor; rings and cloaks in the pack add nothing
    expect(sheet.armorClass.value).toBe(21);
  });

  it('adds the bonus of magic armor to its value', () => {
    const sheet = deriveCharacterSheet(fighter, srd, { carried: carrying('dragon-scale-mail') });
    // Scale Mail 14, Dexterity +2 (max 2), magic +1, Defense 1
    expect(sheet.armorClass).toMatchObject({ value: 18, armor: item('dragon-scale-mail') });
  });
});
