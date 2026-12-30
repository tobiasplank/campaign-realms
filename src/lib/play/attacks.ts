/**
 * Weapon attacks of the interactive sheet, derived from the equipment
 * (SRD 5.2.1, "Making an Attack"):
 *
 * - Melee attacks use Strength, ranged attacks Dexterity; Finesse weapons
 *   use the better of both.
 * - The proficiency bonus applies when the character is proficient with the
 *   weapon.
 * - Damage adds the same ability modifier.
 * - Unarmed Strike: Strength, 1 + modifier bludgeoning. With the Monk's
 *   Martial Arts the die of the counter and the better of Strength or
 *   Dexterity apply.
 *
 * - Weapon Mastery: the weapon's mastery property applies only when the
 *   character chose that kind of weapon (`weaponMasteries`).
 * - Extra Attack: attacks per Attack action from the class features Extra
 *   Attack (two), Two Extra Attacks (three) and Three Extra Attacks (four);
 *   they don't add up across classes.
 *
 * - Magic weapons: `bonus.weapon` adds to attack and damage rolls; Weapon
 *   Mastery chosen for the base weapon (`base`, a Dagger for a Dagger of
 *   Venom) counts for them (plan 20261217_plan_srd_magic_items.md, M2).
 *
 * Fighting styles and feats are not included.
 */
import type { RulesContent } from '../rules/srd521/content';
import { magicWorks } from '../items/magic';
import type { CharacterSheet } from '../rules/srd521/types';
import type { DamageType, WeaponMastery } from '../srd/schema';
import { srdRef } from '../srd/content';
import { formatModifier, parseDice } from './dice';
import { itemTier, stageBonus, stageOf, weaponUnusable } from '../items/conditions';

export interface WeaponAttack {
  /** Item reference, or `unarmed` */
  ref: string;
  attackBonus: number;
  /** Damage formula including the modifier (`1d8+3`) */
  damage: string;
  /** Two-handed damage of Versatile weapons */
  versatile: string | null;
  damageType: DamageType;
  proficient: boolean;
  /** Stage of the weapon's condition (phase L house rule) */
  condition?: string;
  /** Share of the rolled damage that counts, in percent (100 without a penalty) */
  damagePercent: number;
  /** Extra damage from the item's condition stage (house rule), already in the formulas */
  conditionBonus?: number;
  /** The weapon is broken and can't attack */
  unusable: boolean;
  /** A ranged weapon (encounter action cards show a bow, G4) */
  ranged?: true;
  /** Feet a melee weapon reaches */
  reach?: number;
  /** Normal and long range in feet of what is shot or thrown */
  distance?: readonly [number, number];
  /** The weapon's mastery property, when the character may use it */
  mastery?: WeaponMastery;
  /**
   * Light weapons while the character carries two of them (S2): the damage of
   * the extra attack as a Bonus Action, without a positive ability modifier
   * unless the character has Two-Weapon Fighting (SRD 5.2.1 "Light")
   */
  offHand?: string;
}

/** Attacks per Attack action by the feature that grants them */
const EXTRA_ATTACKS: Readonly<Record<string, number>> = { 'extra-attack': 2, 'two-extra-attacks': 3, 'three-extra-attacks': 4 };

/** How many attacks the Attack action makes (SRD 5.2.1 Extra Attack); one without such a feature */
export function attacksPerAction(sheet: Pick<CharacterSheet, 'features'>): number {
  return sheet.features.reduce((most, feature) => (feature.source === 'class' || feature.source === 'subclass' ? Math.max(most, EXTRA_ATTACKS[feature.key] ?? 1) : most), 1);
}

export const UNARMED_STRIKE = 'unarmed';

/**
 * What the extra attack of the Light property uses: a Bonus Action, or
 * nothing beyond the Attack action (undefined) once the character has learned
 * the mastery Nick of the weapon it is made with (SRD 5.2.1). The fight's
 * card, its group and the explanations all ask here.
 */
export const secondAttackCost = ({ mastery }: Pick<WeaponAttack, 'mastery'>): 'bonus' | undefined => (mastery === 'nick' ? undefined : 'bonus');

const damageFormula = (dice: string, modifier: number) => (parseDice(dice) ? `${dice}${formatModifier(modifier)}` : String(Math.max(0, Number(dice) + modifier)));

export function weaponAttacks(sheet: CharacterSheet, content: RulesContent): WeaponAttack[] {
  const str = sheet.abilities.str.modifier;
  const dex = sheet.abilities.dex.modifier;
  const proficient = new Set(sheet.proficiencies.weapons);
  const attacks: WeaponAttack[] = [];
  const seen = new Set<string>();
  const stages = sheet.itemConditions?.stages ?? [];
  const penalty = sheet.itemConditions?.weaponPenalty ?? false;
  const entries = sheet.carried ?? sheet.equipment.items;
  const lightCount = entries.reduce((sum, entry) => sum + (content.get('item', entry.item)?.data.weapon?.properties.includes('light') ? entry.quantity : 0), 0);
  const twoWeapons = sheet.feats.includes(srdRef('feat', 'two-weapon-fighting'));
  for (const entry of entries) {
    const item = content.get('item', entry.item);
    const weapon = item?.data.weapon;
    const stage = stages.length > 0 ? stageOf(stages, entry.condition) : null;
    const key = `${entry.item}|${stage?.id ?? ''}`;
    if (!item || !weapon || seen.has(key)) continue;
    seen.add(key);
    const finesse = weapon.properties.includes('finesse');
    const modifier = finesse ? Math.max(str, dex) : weapon.range === 'ranged' ? dex : str;
    const isProficient = proficient.has(item.ref);
    // A weapon that requires Attunement adds its bonus only while attuned
    const magic = magicWorks(item, item.ref, sheet.attuned) ? (item.data.bonus?.weapon ?? 0) : 0;
    // Item condition house rule: a quality stage adds damage by the weapon's rarity, never to the attack roll
    const edge = stageBonus(stage, 'damage', itemTier(item));
    const base = item.data.base ? content.resolve('item', item.data.base) : null;
    const mastered = sheet.weaponMasteries.includes(item.ref) || (base !== null && sheet.weaponMasteries.includes(base));
    attacks.push({
      ref: item.ref,
      attackBonus: modifier + magic + (isProficient ? sheet.proficiencyBonus : 0),
      damage: damageFormula(weapon.damage.dice, modifier + magic + edge),
      versatile: weapon.versatileDice ? damageFormula(weapon.versatileDice, modifier + magic + edge) : null,
      damageType: weapon.damage.type,
      proficient: isProficient,
      ...(stage ? { condition: stage.id } : {}),
      ...(edge > 0 ? { conditionBonus: edge } : {}),
      damagePercent: stage && penalty ? 100 - stage.weapon : 100,
      unusable: weaponUnusable(stage, penalty),
      ...(weapon.range === 'ranged' ? { ranged: true as const } : {}),
      ...(weapon.range === 'melee' ? { reach: weapon.properties.includes('reach') ? 10 : 5 } : {}),
      ...(weapon.distance ? { distance: weapon.distance } : {}),
      ...(weapon.mastery && mastered ? { mastery: weapon.mastery } : {}),
      ...(lightCount >= 2 && weapon.properties.includes('light') ? { offHand: damageFormula(weapon.damage.dice, (twoWeapons ? modifier : Math.min(0, modifier)) + magic + edge) } : {}),
    });
  }
  const martialArts = sheet.counters['martial-arts'];
  const martialDie = typeof martialArts === 'string' && parseDice(martialArts) ? martialArts : null;
  const unarmed = martialDie ? Math.max(str, dex) : str;
  attacks.push({
    ref: UNARMED_STRIKE,
    attackBonus: unarmed + sheet.proficiencyBonus,
    damage: martialDie ? damageFormula(martialDie, unarmed) : String(Math.max(0, 1 + unarmed)),
    versatile: null,
    damageType: 'bludgeoning',
    proficient: true,
    damagePercent: 100,
    unusable: false,
    reach: 5,
  });
  return attacks;
}
