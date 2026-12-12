/**
 * Armor Class from the carried armor and Shield, Dexterity and features such
 * as Unarmored Defense. The build doesn't record what is worn, so the sheet
 * shows the best combination the character is trained for.
 */
import type { Ability } from '../../srd/schema.ts';
import { abilityModifier } from './abilities.ts';
import type { ResolvedBuild } from './choices.ts';
import type { RulesContent } from './content.ts';
import type { AbilityScores, CharacterSheet, InventoryEntry, SheetConditions } from './types.ts';
import { armorContribution, stageOf } from '../../items/conditions.ts';

export const SHIELD_BONUS = 2;

export function armorClass(
  resolved: ResolvedBuild,
  content: RulesContent,
  scores: AbilityScores,
  inventory: readonly InventoryEntry[],
  armorTraining: ReadonlySet<string>,
  conditions: SheetConditions | null = null,
): CharacterSheet['armorClass'] {
  const dex = abilityModifier(scores.dex);
  const stages = conditions?.stages ?? [];
  // Each condition of an item is its own candidate (a worn and a new shield)
  const owned = inventory.flatMap((entry) => {
    const item = content.get('item', entry.item);
    return item ? [{ item, stage: stages.length > 0 ? stageOf(stages, entry.condition) : null }] : [];
  });
  const armors = owned.filter(({ item }) => item.data.armor && item.data.armor.training !== 'shield' && armorTraining.has(item.data.armor.training));
  // The best shield after its condition
  const shield =
    owned
      .filter(({ item }) => item.data.armor?.training === 'shield' && armorTraining.has('shield'))
      .sort((a, b) => armorContribution(SHIELD_BONUS, b.stage) - armorContribution(SHIELD_BONUS, a.stage))[0] ?? null;
  const shieldBonus = shield ? armorContribution(SHIELD_BONUS, shield.stage) : 0;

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
  const withShield = (value: number, allow: boolean, armorRef: string | null, ud: boolean, armorStage: { id: string } | null = null, armorLoss = 0) => {
    const armorPart = armorStage ? { armorCondition: armorStage.id } : {};
    candidates.push({ value: value + armorBonus, armor: armorRef, shield: null, unarmoredDefense: ud, ...armorPart, ...(armorLoss > 0 ? { conditionLoss: armorLoss } : {}) });
    if (shield && allow) {
      const loss = armorLoss + SHIELD_BONUS - shieldBonus;
      candidates.push({
        value: value + armorBonus + shieldBonus,
        armor: armorRef,
        shield: shield.item.ref,
        unarmoredDefense: ud,
        ...armorPart,
        ...(shield.stage ? { shieldCondition: shield.stage.id } : {}),
        ...(loss > 0 ? { conditionLoss: loss } : {}),
      });
    }
  };
  withShield(10 + dex, true, null, false);
  for (const grant of unarmored) {
    const value = 10 + dex + grant.abilities.reduce((sum, ability) => sum + abilityModifier(scores[ability]), 0);
    withShield(value, grant.allowShield, null, true);
  }
  for (const { item, stage } of armors) {
    const armor = item.data.armor!;
    const dexPart = armor.dexterity === 'full' ? dex : armor.dexterity === 'max2' ? Math.min(dex, 2) : 0;
    // The condition lowers the armor's share over 10 (plan section 13)
    const share = Math.max(0, armor.baseArmorClass - 10);
    const kept = armorContribution(share, stage);
    withShield(10 + kept + dexPart + wornArmorBonus, true, item.ref, false, stage, share - kept);
  }
  // Highest value; on a tie prefer fewer items
  return candidates.reduce((best, candidate) => {
    if (candidate.value !== best.value) return candidate.value > best.value ? candidate : best;
    const items = (c: Candidate) => (c.armor ? 1 : 0) + (c.shield ? 1 : 0);
    return items(candidate) < items(best) ? candidate : best;
  });
}
