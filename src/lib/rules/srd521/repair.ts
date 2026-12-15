/**
 * Repairing items under the item condition house rule (phase L3, plan
 * section 13): the tool that fits an item's material, the DC of a repair
 * check and the material cost. All values are house rule defaults.
 */
import type { ItemData } from '../../srd/schema.ts';

export const REPAIR_MATERIALS = ['metal', 'leather', 'wood', 'cloth', 'mechanism'] as const;
export type RepairMaterial = (typeof REPAIR_MATERIALS)[number];

/** SRD 5.2.1 tools by material */
export const REPAIR_TOOLS: Record<RepairMaterial, string> = {
  metal: 'smiths-tools',
  leather: 'leatherworkers-tools',
  wood: 'woodcarvers-tools',
  cloth: 'weavers-tools',
  mechanism: 'tinkers-tools',
};

const WOOD = /(^|[:-])(shortbow|longbow|light-crossbow|heavy-crossbow|hand-crossbow|quarterstaff|club|greatclub|javelin|spear|blowgun|musket|pistol)$/;
const LEATHER = /(^|[:-])(sling|whip|leather-armor|studded-leather-armor|hide-armor)$/;
const CLOTH = /(^|[:-])(padded-armor|net)$/;

/** Material of an item; null when no tool repairs it (gear without a material) */
export function materialOf(ref: string, data: ItemData): RepairMaterial | null {
  if (data.durability?.material) return data.durability.material;
  if (!data.weapon && !data.armor) return null;
  const slug = ref.replace(/@.*$/, '');
  if (WOOD.test(slug)) return 'wood';
  if (LEATHER.test(slug)) return 'leather';
  if (CLOTH.test(slug)) return 'cloth';
  return 'metal';
}

/**
 * DC of a repair check by the stage the item is in: the worst stage (or an
 * unusable one) 15, the stage right below the default stage 12, others 10
 * (plan: worn 12, badly worn 10, broken 15).
 */
export function repairDc(stageIndex: number, defaultIndex: number, unusable: boolean, last: boolean): number {
  if (unusable || last) return 15;
  return stageIndex === defaultIndex + 1 ? 12 : 10;
}

/** Material cost of one stage in copper: a share of the base price (default 10 %) */
export const repairCost = (copper: number | undefined, percent = 10): number => Math.floor(((copper ?? 0) * percent) / 100);

/** A failed check by this much or more uses up the material */
export const REPAIR_MATERIAL_LOST_BY = 5;

/** DC of mending small nicks with tools */
export const NICK_DC = 8;

/** Bonus of a tool check: the ability modifier plus the Proficiency Bonus when proficient with the tool */
export const toolCheckBonus = (abilityModifier: number, proficient: boolean, proficiencyBonus: number): number => abilityModifier + (proficient ? proficiencyBonus : 0);

/** Result of a tool check: success moves a stage, a failure by `REPAIR_MATERIAL_LOST_BY` or more uses up the material */
export function toolOutcome(total: number, dc: number): { success: boolean; materialLost: boolean } {
  const success = total >= dc;
  return { success, materialLost: success || dc - total >= REPAIR_MATERIAL_LOST_BY };
}
