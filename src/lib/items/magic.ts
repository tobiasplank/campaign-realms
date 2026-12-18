/**
 * Which magic items work on the sheet and what they add (plan
 * documentation/20261217_plan_srd_magic_items.md, M2): items that require
 * Attunement only while the character is attuned to them (play state
 * `attuned`), items with a slot only while worn on the paper doll, items
 * without a slot (a Stone of Good Luck) while carried.
 */
import type { RulesContent } from '../rules/srd521/content.ts';
import type { InventoryEntry } from '../rules/srd521/types.ts';
import type { ItemData } from '../srd/schema.ts';
import type { WornArmor } from '../play/equipment.ts';
import { itemUse } from './use.ts';

type ItemLike = { data: ItemData } | null | undefined;

/**
 * Whether an item's magic works: an item that requires Attunement only while
 * attuned. `attuned` absent: attunement isn't tracked (previews without a
 * play state), so every item works.
 */
export const magicWorks = (item: ItemLike, ref: string, attuned: readonly string[] | undefined): boolean =>
  item?.data.magic?.attunement !== true || attuned === undefined || attuned.includes(ref);

/** Magic items whose bonuses count now: worn ones (armor, Shield, other slots) and carried ones without a slot */
export function activeMagicItems(worn: WornArmor | null | undefined, carried: readonly InventoryEntry[], content: RulesContent, attuned: readonly string[] | undefined): { ref: string; data: ItemData }[] {
  const refs = new Set([...(worn?.armor ? [worn.armor.ref] : []), ...(worn?.shield ? [worn.shield.ref] : []), ...(worn?.others ?? [])]);
  for (const line of carried) {
    if (line.quantity <= 0) continue;
    const item = content.get('item', line.item);
    if (item?.data.magic && (itemUse({ ref: line.item, data: item.data }).slots?.length ?? 0) === 0) refs.add(line.item);
  }
  return [...refs].flatMap((ref) => {
    const item = content.get('item', ref);
    return item?.data.magic && magicWorks(item, ref, attuned) ? [{ ref, data: item.data }] : [];
  });
}

type NumberBonus = 'saves' | 'spellAttack' | 'spellDc';

/** The sum of one bonus over the active items */
export const magicBonus = (items: readonly { data: ItemData }[], key: NumberBonus): number => items.reduce((sum, item) => sum + (item.data.bonus?.[key] ?? 0), 0);
