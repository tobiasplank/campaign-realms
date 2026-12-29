/**
 * Armor Class from the carried armor and Shield, Dexterity and features such
 * as Unarmored Defense. The build doesn't record what is worn: without
 * `worn` (the paper doll in the play state) the sheet shows the best
 * combination the character is trained for; with it only the worn armor
 * and the Shield in hand count, trained or not.
 */
import type { Ability } from '../../srd/schema.ts';
import { abilityModifier } from './abilities.ts';
import { sizeOf, type ResolvedBuild } from './choices.ts';
import type { RulesContent } from './content.ts';
import type { AbilityScores, CharacterSheet, InventoryEntry, SheetConditions } from './types.ts';
import { armorContribution, itemTier, stageOf } from '../../items/conditions.ts';
import type { WornArmor, WornItem } from '../../play/equipment.ts';
import { magicWorks } from '../../items/magic.ts';
import { assumedWorn, wearerOf } from '../../items/wearers.ts';

export const SHIELD_BONUS = 2;

export function armorClass(
  resolved: ResolvedBuild,
  content: RulesContent,
  scores: AbilityScores,
  inventory: readonly InventoryEntry[],
  armorTraining: ReadonlySet<string>,
  conditions: SheetConditions | null = null,
  worn: WornArmor | null = null,
  attuned?: readonly string[],
): CharacterSheet['armorClass'] {
  const dex = abilityModifier(scores.dex);
  const stages = conditions?.stages ?? [];
  // Each condition of an item is its own candidate (a worn and a new shield);
  // without item conditions every line of an item is the same
  const isWorn = (pick: WornItem | null, ref: string, condition: string | undefined) =>
    !!pick && pick.ref === ref && (stages.length === 0 || (pick.condition ?? null) === (condition ?? null));
  const lines = inventory.flatMap((entry) => {
    const item = content.get('item', entry.item);
    return item ? [{ entry, item, stage: stages.length > 0 ? stageOf(stages, entry.condition) : null }] : [];
  });
  // Assumed is only what the character could put on, or had before the item was changed; whom an item names stays open here, so such armor counts once it is worn
  const wearer = wearerOf(resolved.build, sizeOf(resolved), null);
  const armors = worn
    ? lines.filter(({ entry, item }) => item.data.armor && item.data.armor.training !== 'shield' && isWorn(worn.armor, entry.item, entry.condition)).slice(0, 1)
    : lines.filter(({ entry, item }) => item.data.armor && item.data.armor.training !== 'shield' && armorTraining.has(item.data.armor.training) && assumedWorn(item, entry.item, wearer));
  // The best shield after its condition, or the one in hand
  const shield =
    (worn
      ? lines.filter(({ entry, item }) => item.data.armor?.training === 'shield' && isWorn(worn.shield, entry.item, entry.condition))
      : lines.filter(({ entry, item }) => item.data.armor?.training === 'shield' && armorTraining.has('shield') && assumedWorn(item, entry.item, wearer))
    ).sort((a, b) => armorContribution(SHIELD_BONUS, b.stage, itemTier(b.item)) - armorContribution(SHIELD_BONUS, a.stage, itemTier(a.item)))[0] ?? null;
  // Magic bonuses (plan 20261217_plan_srd_magic_items.md, M2): a Shield +1 adds to its own share,
  // armor +1 to the armor's value, worn items such as a Ring of Protection to every value, Bracers
  // of Defense only without armor and Shield; items that require Attunement only while attuned
  const bonusOf = (ref: string) => {
    const item = content.get('item', ref);
    return magicWorks(item, ref, attuned) ? item?.data.bonus : undefined;
  };
  const magicOf = (ref: string) => bonusOf(ref)?.armorClass ?? 0;
  const shieldBonus = shield ? armorContribution(SHIELD_BONUS, shield.stage, itemTier(shield.item)) + magicOf(shield.item.ref) : 0;
  const others = (worn?.others ?? []).filter((ref) => !content.get('item', ref)?.data.armor);
  const wornBonus = others.reduce((sum, ref) => sum + (bonusOf(ref)?.unarmored ? 0 : magicOf(ref)), 0);
  const unarmoredBonus = others.reduce((sum, ref) => sum + (bonusOf(ref)?.unarmored ? magicOf(ref) : 0), 0);
  // A base Armor Class without armor (Robe of the Archmagi: 15 + Dexterity)
  const unarmoredBase = Math.max(0, ...others.map((ref) => bonusOf(ref)?.unarmoredBase ?? 0));

  let armorBonus = wornBonus;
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
  // What the conditions of armor and Shield take away or, with stage bonuses, add
  const conditionNet = (loss: number) => (loss > 0 ? { conditionLoss: loss } : loss < 0 ? { conditionBonus: -loss } : {});
  const candidates: Candidate[] = [];
  const withShield = (value: number, allow: boolean, armorRef: string | null, ud: boolean, armorStage: { id: string } | null = null, armorLoss = 0) => {
    const armorPart = armorStage ? { armorCondition: armorStage.id } : {};
    const bare = armorRef === null ? unarmoredBonus : 0;
    candidates.push({ value: value + armorBonus + bare, armor: armorRef, shield: null, unarmoredDefense: ud, ...armorPart, ...conditionNet(armorLoss) });
    if (shield && allow) {
      const loss = armorLoss + SHIELD_BONUS - armorContribution(SHIELD_BONUS, shield.stage, itemTier(shield.item));
      candidates.push({
        value: value + armorBonus + shieldBonus,
        armor: armorRef,
        shield: shield.item.ref,
        unarmoredDefense: ud,
        ...armorPart,
        ...(shield.stage ? { shieldCondition: shield.stage.id } : {}),
        ...conditionNet(loss),
      });
    }
  };
  withShield(10 + dex, true, null, false);
  if (unarmoredBase > 0) withShield(unarmoredBase + dex, true, null, false);
  for (const grant of unarmored) {
    const value = 10 + dex + grant.abilities.reduce((sum, ability) => sum + abilityModifier(scores[ability]), 0);
    withShield(value, grant.allowShield, null, true);
  }
  for (const { item, stage } of armors) {
    const armor = item.data.armor!;
    const dexPart = armor.dexterity === 'full' ? dex : armor.dexterity === 'max2' ? Math.min(dex, 2) : 0;
    // The condition lowers the armor's share over 10 (plan section 13)
    const share = Math.max(0, armor.baseArmorClass - 10);
    const kept = armorContribution(share, stage, itemTier(item));
    withShield(10 + kept + dexPart + wornArmorBonus + magicOf(item.ref), true, item.ref, false, stage, share - kept);
  }
  // What is worn decides: its armor (or none) and a Shield only when one is in hand
  const allowed = worn
    ? candidates.filter((candidate) => candidate.armor === (armors[0]?.item.ref ?? null) && (candidate.shield !== null) === (shield !== null))
    : candidates;
  // Highest value; on a tie prefer fewer items
  return (allowed.length > 0 ? allowed : candidates).reduce((best, candidate) => {
    if (candidate.value !== best.value) return candidate.value > best.value ? candidate : best;
    const items = (c: Candidate) => (c.armor ? 1 : 0) + (c.shield ? 1 : 0);
    return items(candidate) < items(best) ? candidate : best;
  });
}
