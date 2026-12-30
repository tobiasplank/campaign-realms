/**
 * What the fight field shows of a character's weapons beside their attack
 * options (plan 20261229_plan_fight_field.md): picture, damage type and
 * properties, by the option's name. They stay out of `AttackOption`, which
 * travels in events of the fight. Pure.
 */
import { UNARMED_STRIKE, weaponAttacks, type WeaponAttack } from '../play/attacks';
import type { RulesContent } from '../rules/srd521/content';
import type { CharacterSheet } from '../rules/srd521/types';
import { localize } from '../srd/content';
import { entryImage } from '../srd/entryImage';
import type { SrdImage } from '../srd/overrides';
import type { WeaponMastery, WeaponProperty } from '../srd/schema';
import { formatMessage } from '../ui/format';
import { clip } from '../validate';
import { ATTACK_NAME_MAX } from './events';
import { sheetWeaponName } from './weaponNames';

export interface WeaponFacts {
  attack: WeaponAttack;
  /** The weapon's own name, also for the second attack with it */
  weapon: string;
  image: SrdImage | null;
  properties: readonly WeaponProperty[];
  /** The mastery property of the weapon, learned or not; null for the Unarmed Strike */
  mastery: WeaponMastery | null;
  ranged: boolean;
  /** How many of it the character carries; one for the Unarmed Strike */
  count: number;
  /** The extra attack of the Light property */
  second: boolean;
}

/** The weapons of a sheet by the names of their attack options */
export function weaponFacts(sheet: CharacterSheet, content: RulesContent, locale: string, unarmedName: string, offHandName: string): Map<string, WeaponFacts> {
  const facts = new Map<string, WeaponFacts>();
  const carried = sheet.carried ?? sheet.equipment.items;
  for (const attack of weaponAttacks(sheet, content)) {
    const item = attack.ref === UNARMED_STRIKE ? null : content.get('item', attack.ref);
    const data = item?.data.weapon;
    const name = sheetWeaponName(attack.ref, content, locale, unarmedName);
    // The same weapon in another condition has the same name; the first one stands for both
    if (facts.has(name)) continue;
    const entry: WeaponFacts = {
      attack,
      weapon: name,
      image: (item && entryImage(item)) ?? null,
      properties: data?.properties ?? [],
      mastery: data?.mastery ?? null,
      ranged: data?.range === 'ranged',
      count: item ? carried.reduce((sum, line) => sum + (line.item === attack.ref ? line.quantity : 0), 0) : 1,
      second: false,
    };
    facts.set(name, entry);
    if (attack.offHand && item) facts.set(clip(formatMessage(offHandName, { weapon: localize(item.name, locale) }), ATTACK_NAME_MAX), { ...entry, second: true });
  }
  return facts;
}

/** The attacks that open the extra attack `second`: another Light weapon, or the same kind when the character has two of it (SRD 5.2.1 Light) */
export const opensSecond = (facts: ReadonlyMap<string, WeaponFacts>, second: WeaponFacts): string[] =>
  [...facts].filter(([, entry]) => !entry.second && entry.properties.includes('light') && (entry.weapon !== second.weapon || entry.count > 1)).map(([name]) => name);
