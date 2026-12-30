/**
 * Sneak Attack in a running fight (session feedback of 2026-12-29; SRD 5.2.1,
 * Rogue): once per turn extra dice on one creature hit with a Finesse or
 * Ranged weapon, with Advantage, or without Disadvantage when an ally who can
 * act stands within 5 feet of the target. The fight knows distances only on
 * the track of a pursuit; elsewhere the player says whether an ally is there.
 * The dice join the attack's damage before the roll, so a Critical Hit doubles
 * them and a miss spends nothing. Pure.
 */
import { weaponAttacks } from '../play/attacks';
import type { RulesContent } from '../rules/srd521/content';
import type { CharacterSheet } from '../rules/srd521/types';
import { formatMessage } from '../ui/format';
import { clip } from '../validate';
import { reachOn } from './chaseTurn';
import { ATTACK_NAME_MAX, type AttackMode, type AttackOption } from './events';
import { INCAPACITATING } from './fold';
import { sheetWeaponName } from './weaponNames';
import { relationBetween, type Combatant, type EncounterState } from './state';

/** `sneakOf` (play/sneakAttack.ts) with its name in the page's language */
export interface SneakAttack {
  name: string;
  dice: string;
}

/** Whether an option of the fight is an attack with a Finesse or Ranged weapon of the sheet; "Dagger, second weapon" counts as the Dagger */
export function sneakWeapon(option: string, sheet: CharacterSheet, content: RulesContent, locale: string, offHandName: string): boolean {
  return weaponAttacks(sheet, content).some((attack) => {
    const weapon = content.get('item', attack.ref)?.data.weapon;
    if (!weapon || (weapon.range !== 'ranged' && !weapon.properties.includes('finesse'))) return false;
    const name = sheetWeaponName(attack.ref, content, locale, '');
    return option === name || option === clip(formatMessage(offHandName, { weapon: name }), ATTACK_NAME_MAX);
  });
}

/** Whether the turn's Sneak Attack is spent: an attack with it hit or still waits for its outcome */
export const sneakSpent = (state: Pick<EncounterState, 'attacks' | 'turnSeq'>, pid: string, sneak: SneakAttack): boolean =>
  state.attacks.some((record) => record.pid === pid && record.seq > state.turnSeq && record.name.includes(sneak.name) && (record.outcome === 'hit' || record.outcome === 'half' || record.outcome === 'pending'));

/** On the track: whether an ally who can act stands beside the target */
export function allyBeside(state: Pick<EncounterState, 'track' | 'combatants' | 'relations'>, actor: Combatant, target: string): boolean {
  return state.combatants.some((item) => {
    if (item.pid === actor.pid || item.pid === target || item.away || item.gaveUp || item.health === 'defeated' || item.conditions.some((condition) => INCAPACITATING.has(condition))) return false;
    return relationBetween(state, actor, item) === 'allied' && reachOn(state, item.pid, target, { reach: 5 })?.missing === 0;
  });
}

/** How the attack stands: it counts on its own (`advantage`, `ally`), the player has to confirm the ally (`ask`), or it can't count */
export type SneakStanding = 'advantage' | 'ally' | 'ask' | 'disadvantage' | 'spent' | 'targets';

export function sneakStanding(state: EncounterState, actor: Combatant, targets: readonly string[], mode: AttackMode, sneak: SneakAttack): SneakStanding {
  if (sneakSpent(state, actor.pid, sneak)) return 'spent';
  if (targets.length > 1) return 'targets';
  if (mode === 'disadvantage') return 'disadvantage';
  if (mode === 'advantage') return 'advantage';
  return targets.length === 1 && allyBeside(state, actor, targets[0]) ? 'ally' : 'ask';
}

/** The attack with the extra dice; its name says so in every list */
export const withSneak = (option: AttackOption, sneak: SneakAttack, nameTemplate: string): AttackOption => ({
  ...option,
  // The feature stays whole, `sneakSpent` looks for it: a long weapon name gives way
  name: formatMessage(nameTemplate, { weapon: clip(option.name, ATTACK_NAME_MAX - formatMessage(nameTemplate, { weapon: '', feature: sneak.name }).length), feature: sneak.name }),
  damage: option.damage ? `${option.damage}+${sneak.dice}` : sneak.dice,
});
