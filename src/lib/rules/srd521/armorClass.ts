/**
 * Armor Class from the carried armor and Shield, Dexterity and features such
 * as Unarmored Defense. The build doesn't record what is worn, so the sheet
 * shows the best combination the character is trained for.
 */
import type { Ability } from '../../srd/schema.ts';
import { abilityModifier } from './abilities.ts';
import type { ResolvedBuild } from './choices.ts';
import type { RulesContent } from './content.ts';
import type { AbilityScores, CharacterSheet, InventoryEntry } from './types.ts';

export const SHIELD_BONUS = 2;

export function armorClass(
  resolved: ResolvedBuild,
  content: RulesContent,
  scores: AbilityScores,
  inventory: readonly InventoryEntry[],
  armorTraining: ReadonlySet<string>,
): CharacterSheet['armorClass'] {
  const dex = abilityModifier(scores.dex);
  const owned = inventory.map((entry) => content.get('item', entry.item)).filter((item) => item !== null);
  const armors = owned.filter((item) => item.data.armor && item.data.armor.training !== 'shield' && armorTraining.has(item.data.armor.training));
  const shield = owned.find((item) => item.data.armor?.training === 'shield' && armorTraining.has('shield')) ?? null;

  let armorBonus = 0;
  const unarmored: { abilities: readonly Ability[]; allowShield: boolean }[] = [];
  for (const { grant } of resolved.grants) {
    if (grant.type === 'armor-class') armorBonus += grant.requiresArmor ? 0 : grant.bonus;
    if (grant.type === 'unarmored-defense') unarmored.push(grant);
  }
  const wornArmorBonus = resolved.grants.reduce(
    (sum, { grant }) => sum + (grant.type === 'armor-class' && grant.requiresArmor ? grant.bonus : 0),
    0,
  );

  type Candidate = CharacterSheet['armorClass'];
  const candidates: Candidate[] = [];
  const withShield = (value: number, allow: boolean, armorRef: string | null, ud: boolean) => {
    candidates.push({ value: value + armorBonus, armor: armorRef, shield: null, unarmoredDefense: ud });
    if (shield && allow) candidates.push({ value: value + armorBonus + SHIELD_BONUS, armor: armorRef, shield: shield.ref, unarmoredDefense: ud });
  };
  withShield(10 + dex, true, null, false);
  for (const grant of unarmored) {
    const value = 10 + dex + grant.abilities.reduce((sum, ability) => sum + abilityModifier(scores[ability]), 0);
    withShield(value, grant.allowShield, null, true);
  }
  for (const item of armors) {
    const armor = item.data.armor!;
    const dexPart = armor.dexterity === 'full' ? dex : armor.dexterity === 'max2' ? Math.min(dex, 2) : 0;
    withShield(armor.baseArmorClass + dexPart + wornArmorBonus, true, item.ref, false);
  }
  // Highest value; on a tie prefer fewer items
  return candidates.reduce((best, candidate) => {
    if (candidate.value !== best.value) return candidate.value > best.value ? candidate : best;
    const items = (c: Candidate) => (c.armor ? 1 : 0) + (c.shield ? 1 : 0);
    return items(candidate) < items(best) ? candidate : best;
  });
}
