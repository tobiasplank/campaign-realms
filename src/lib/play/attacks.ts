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
 * Fighting styles, magic bonuses and feats are not included.
 */
import type { RulesContent } from '../rules/srd521/content';
import type { CharacterSheet } from '../rules/srd521/types';
import type { DamageType } from '../srd/schema';
import { formatModifier, parseDice } from './dice';
import { stageOf, weaponUnusable } from '../items/conditions';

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
  /** The weapon is broken and can't attack */
  unusable: boolean;
  /** A ranged weapon (encounter action cards show a bow, G4) */
  ranged?: true;
}

export const UNARMED_STRIKE = 'unarmed';

const damageFormula = (dice: string, modifier: number) => (parseDice(dice) ? `${dice}${formatModifier(modifier)}` : String(Math.max(0, Number(dice) + modifier)));

export function weaponAttacks(sheet: CharacterSheet, content: RulesContent): WeaponAttack[] {
  const str = sheet.abilities.str.modifier;
  const dex = sheet.abilities.dex.modifier;
  const proficient = new Set(sheet.proficiencies.weapons);
  const attacks: WeaponAttack[] = [];
  const seen = new Set<string>();
  const stages = sheet.itemConditions?.stages ?? [];
  const penalty = sheet.itemConditions?.weaponPenalty ?? false;
  for (const entry of sheet.carried ?? sheet.equipment.items) {
    const item = content.get('item', entry.item);
    const weapon = item?.data.weapon;
    const stage = stages.length > 0 ? stageOf(stages, entry.condition) : null;
    const key = `${entry.item}|${stage?.id ?? ''}`;
    if (!item || !weapon || seen.has(key)) continue;
    seen.add(key);
    const finesse = weapon.properties.includes('finesse');
    const modifier = finesse ? Math.max(str, dex) : weapon.range === 'ranged' ? dex : str;
    const isProficient = proficient.has(item.ref);
    attacks.push({
      ref: item.ref,
      attackBonus: modifier + (isProficient ? sheet.proficiencyBonus : 0),
      damage: damageFormula(weapon.damage.dice, modifier),
      versatile: weapon.versatileDice ? damageFormula(weapon.versatileDice, modifier) : null,
      damageType: weapon.damage.type,
      proficient: isProficient,
      ...(stage ? { condition: stage.id } : {}),
      damagePercent: stage && penalty ? 100 - stage.weapon : 100,
      unusable: weaponUnusable(stage, penalty),
      ...(weapon.range === 'ranged' ? { ranged: true as const } : {}),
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
  });
  return attacks;
}
