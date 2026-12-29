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
import { srdRef } from '../../srd/content';
import { weaponAttacks } from '../attacks';
import { parseDice } from '../dice';
import { wornArmor } from '../equipment';
import { itemChargesKey } from '../itemCharges';
import { castChoices, castingStats, itemSpellGrants, spellbookEntries, statsFor } from '../spellbook';
import { magicWorks } from '../../items/magic';
import { ATTUNEMENT_MAX, DOSES_MAX, emptyPlayState, longRest, nextDose, parsePlayState, playLimits, setAttuned, setDoses } from '../state';
import { curesOf, dosesOf, healingOf } from '../equipment';
import { applyPlayPatch, playPatch } from '../requests';

const premades = JSON.parse(readFileSync(new URL('../../../data/premade/characters.json', import.meta.url), 'utf8')) as PremadeRow[];
// Human Fighter: Strength 17, Dexterity 14, Defense, Weapon Mastery with Greatsword, Longbow and Javelin
const fighter = parsePremade(premades.find((row) => row.slug === 'human-fighter')!)!.build;
const wizard = parsePremade(premades.find((row) => row.slug === 'elf-wizard')!)!.build;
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

describe('spells and charges of magic items', () => {
  const wand = item('wand-of-fireballs');
  // The fighter holds the wand: no spellcasting of its own
  const sheet = deriveCharacterSheet(fighter, srd, { carried: carrying('wand-of-fireballs', 'staff-of-healing') });
  const equipped = { mainHand: { ref: wand }, offHand: { ref: item('staff-of-healing') } };
  const grants = itemSpellGrants(sheet.carried ?? [], equipped, srd);
  const limits = playLimits(sheet, srd, null);

  it('casts Fireball from the wand at level 3 to 5 for 1 to 3 charges', () => {
    const fireball = spellbookEntries(sheet, srd, grants).find((entry) => entry.ref === srdRef('spell', 'fireball'))!;
    expect(castChoices(fireball, emptyPlayState(), limits).map((choice) => choice.option)).toEqual([
      { kind: 'item', key: itemChargesKey(wand), item: wand, cost: 1, left: 7, level: 3 },
      { kind: 'item', key: itemChargesKey(wand), item: wand, cost: 2, left: 7, level: 4 },
      { kind: 'item', key: itemChargesKey(wand), item: wand, cost: 3, left: 7, level: 5 },
    ]);
  });

  it("uses the wand's save DC, otherwise +0 and the Proficiency Bonus without a spellcasting ability", () => {
    const stats = castingStats(sheet, srd, grants);
    const entries = spellbookEntries(sheet, srd, grants);
    const fireball = entries.find((entry) => entry.ref === srdRef('spell', 'fireball'))!;
    expect(statsFor(fireball, stats, sheet)).toMatchObject({ saveDc: 15, attackBonus: sheet.proficiencyBonus });
    // Staff of Healing: the user's own DC, here 8 + Proficiency Bonus
    const cure = entries.find((entry) => entry.ref === srdRef('spell', 'cure-wounds'))!;
    expect(statsFor(cure, stats, sheet)).toMatchObject({ saveDc: 8 + sheet.proficiencyBonus, attackBonus: sheet.proficiencyBonus, modifier: 0 });
  });

  it('rolls the charges that come back at the Long Rest', () => {
    expect(limits.uses.find((use) => use.key === itemChargesKey(wand))).toMatchObject({ max: 7, recharge: 'long', regain: '1d6+1' });
    const spent = { ...emptyPlayState(), spentUses: { [itemChargesKey(wand)]: 6, [itemChargesKey(item('staff-of-healing'))]: 4 } };
    // The wand rolled 3; the staff got no roll (asked rolls), so all its charges come back
    expect(longRest(spent, limits, { [itemChargesKey(wand)]: 3 }).spentUses).toEqual({ [itemChargesKey(wand)]: 3 });
    expect(longRest(spent, limits, { [itemChargesKey(wand)]: 10 }).spentUses).toEqual({});
    expect(parseDice('1d3')).not.toBeNull();
  });
});

describe('attunement', () => {
  const ring = item('ring-of-protection');
  const others = ['wand-of-fireballs', 'cloak-of-protection', 'sun-blade'].map(item);

  it('attunes to at most three items', () => {
    let state = emptyPlayState();
    for (const ref of others) state = setAttuned(state, ref, true);
    expect(state.attuned).toEqual(others);
    expect(ATTUNEMENT_MAX).toBe(3);
    // A fourth is refused; ending one makes room
    expect(setAttuned(state, ring, true)).toBe(state);
    const freed = setAttuned(setAttuned(state, others[0], false), ring, true);
    expect(freed.attuned).toEqual([...others.slice(1), ring]);
    expect(setAttuned(setAttuned(emptyPlayState(), ring, true), ring, false).attuned).toBeUndefined();
  });

  it('reads only up to three distinct item refs', () => {
    expect(parsePlayState({ ...emptyPlayState(), attuned: [ring] })?.attuned).toEqual([ring]);
    expect(parsePlayState({ ...emptyPlayState(), attuned: [ring, ring] })).toBeNull();
    expect(parsePlayState({ ...emptyPlayState(), attuned: [...others, ring] })).toBeNull();
    expect(parsePlayState({ ...emptyPlayState(), attuned: ['<script>'] })).toBeNull();
    expect(parsePlayState({ ...emptyPlayState(), attuned: [] })).toBeNull();
  });

  it('lets items that require Attunement work only while attuned', () => {
    const data = srd.get('item', ring);
    expect(magicWorks(data, ring, undefined)).toBe(true);
    expect(magicWorks(data, ring, [])).toBe(false);
    expect(magicWorks(data, ring, [ring])).toBe(true);
    // No Attunement needed
    expect(magicWorks(srd.get('item', item('shield-2')), item('shield-2'), [])).toBe(true);
  });

  it('adds the weapon bonus only while attuned', () => {
    const sunBlade = (attuned: string[]) => weaponAttacks(deriveCharacterSheet(fighter, srd, { carried: carrying('sun-blade'), attuned }), srd).find((entry) => entry.ref === item('sun-blade'));
    expect(sunBlade([])?.attackBonus).toBe(5);
    expect(sunBlade([item('sun-blade')])?.attackBonus).toBe(7);
  });

  it('casts the spells of an item only while attuned', () => {
    const wand = item('wand-of-fireballs');
    const sheet = deriveCharacterSheet(fighter, srd, { carried: carrying('wand-of-fireballs') });
    expect(itemSpellGrants(sheet.carried ?? [], { mainHand: { ref: wand } }, srd, [])).toEqual([]);
    expect(itemSpellGrants(sheet.carried ?? [], { mainHand: { ref: wand } }, srd, [wand]).length).toBeGreaterThan(0);
  });
});

describe('saving throw, spell and unarmored bonuses', () => {
  const ring = item('ring-of-protection');
  const get = (ref: string) => srd.get('item', ref);

  it('adds the Ring of Protection to Armor Class and every saving throw while worn and attuned', () => {
    const worn = wornArmor({ chest: { ref: item('chain-mail') }, ringLeft: { ref: ring } }, get);
    const without = deriveCharacterSheet(fighter, srd, { carried: carrying('chain-mail', 'ring-of-protection'), worn, attuned: [] });
    const withRing = deriveCharacterSheet(fighter, srd, { carried: carrying('chain-mail', 'ring-of-protection'), worn, attuned: [ring] });
    expect(withRing.armorClass.value).toBe(without.armorClass.value + 1);
    for (const ability of ['str', 'dex', 'con', 'int', 'wis', 'cha'] as const) expect(withRing.abilities[ability].save).toBe(without.abilities[ability].save + 1);
  });

  it('counts a Stone of Good Luck carried, without a slot', () => {
    const stone = item('stone-of-good-luck-luckstone');
    const plain = deriveCharacterSheet(fighter, srd, { carried: carrying('chain-mail'), attuned: [] });
    const lucky = deriveCharacterSheet(fighter, srd, { carried: carrying('chain-mail', 'stone-of-good-luck-luckstone'), attuned: [stone] });
    expect(lucky.abilities.wis.save).toBe(plain.abilities.wis.save + 1);
  });

  it('adds Bracers of Defense only without armor and Shield', () => {
    const bracers = item('bracers-of-defense');
    const attuned = [bracers];
    const bare = deriveCharacterSheet(wizard, srd, { carried: carrying('bracers-of-defense'), worn: wornArmor({ wrists: { ref: bracers } }, get), attuned });
    const dex = bare.abilities.dex.modifier;
    expect(bare.armorClass.value).toBe(10 + dex + 2);
    const armored = deriveCharacterSheet(fighter, srd, { carried: carrying('chain-mail', 'bracers-of-defense'), worn: wornArmor({ chest: { ref: item('chain-mail') }, wrists: { ref: bracers } }, get), attuned });
    const noBracers = deriveCharacterSheet(fighter, srd, { carried: carrying('chain-mail'), worn: wornArmor({ chest: { ref: item('chain-mail') } }, get), attuned });
    expect(armored.armorClass.value).toBe(noBracers.armorClass.value);
  });

  it('gives the Robe of the Archmagi a base Armor Class of 15 and +2 to spell attacks and the save DC', () => {
    const robe = item('robe-of-the-archmagi');
    const plain = deriveCharacterSheet(wizard, srd, { attuned: [] });
    const robed = deriveCharacterSheet(wizard, srd, { carried: carrying('robe-of-the-archmagi'), worn: wornArmor({ cloak: { ref: robe } }, get), attuned: [robe] });
    expect(robed.armorClass.value).toBe(15 + robed.abilities.dex.modifier);
    expect(robed.spellcasting?.saveDc).toBe((plain.spellcasting?.saveDc ?? 0) + 2);
    expect(robed.spellcasting?.attackBonus).toBe((plain.spellcasting?.attackBonus ?? 0) + 2);
  });

  it('adds the Wand of the War Mage to spell attacks while held', () => {
    const wand = item('wand-of-the-war-mage-2');
    const plain = deriveCharacterSheet(wizard, srd, { attuned: [wand] });
    const held = deriveCharacterSheet(wizard, srd, { carried: carrying('wand-of-the-war-mage-2'), worn: wornArmor({ mainHand: { ref: wand } }, get), attuned: [wand] });
    expect(held.spellcasting?.attackBonus).toBe((plain.spellcasting?.attackBonus ?? 0) + 2);
    expect(held.spellcasting?.saveDc).toBe(plain.spellcasting?.saveDc);
  });
});

describe('items with several doses', () => {
  const ointment = item('srd51-restorative-ointment');

  it('reads the doses, healing and cures of Restorative Ointment', () => {
    const data = srd.get('item', ointment);
    expect(dosesOf(data)).toBe('1d4+1');
    expect(healingOf(data)).toBe('2d8+2');
    expect(curesOf(data)).toEqual(['poisoned']);
    // Potions are used up at once
    expect(dosesOf(srd.get('item', item('potion-of-healing-greater')))).toBeNull();
  });

  it('rolls the doses of a fresh jar and uses it up with the last dose', () => {
    // Rolled 3: two left
    expect(nextDose(undefined, 3)).toEqual({ left: 2, usedUp: false });
    expect(nextDose(2, 99)).toEqual({ left: 1, usedUp: false });
    expect(nextDose(1, 99)).toEqual({ left: 0, usedUp: true });
    // A fresh one with a single dose is used up at once; rolls past the limit are capped
    expect(nextDose(undefined, 1)).toEqual({ left: 0, usedUp: true });
    expect(nextDose(undefined, 50).left).toBe(DOSES_MAX - 1);
  });

  it('keeps the doses of the opened jar in the play state', () => {
    const opened = setDoses(emptyPlayState(), ointment, 2);
    expect(opened.doses).toEqual({ [ointment]: 2 });
    expect(parsePlayState(opened)).toEqual(opened);
    expect(setDoses(opened, ointment, 0).doses).toBeUndefined();
    // DM changes reach the owner entry by entry
    const { patch, merge } = playPatch(emptyPlayState(), opened);
    expect(applyPlayPatch(emptyPlayState(), patch, merge)?.doses).toEqual({ [ointment]: 2 });
  });

  it('rejects doses out of range or for unknown refs', () => {
    expect(parsePlayState({ ...emptyPlayState(), doses: { [ointment]: 0 } })).toBeNull();
    expect(parsePlayState({ ...emptyPlayState(), doses: { [ointment]: DOSES_MAX + 1 } })).toBeNull();
    expect(parsePlayState({ ...emptyPlayState(), doses: { [ointment]: 1.5 } })).toBeNull();
    expect(parsePlayState({ ...emptyPlayState(), doses: { 'no ref': 2 } })).toBeNull();
    expect(parsePlayState({ ...emptyPlayState(), doses: {} })).toBeNull();
  });
});
