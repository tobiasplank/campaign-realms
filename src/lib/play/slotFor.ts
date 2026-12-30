/**
 * The slot of the paper doll that "Equip" in an item's details uses
 * (documentation/rules/inventory.md); only the inventory tab loads it.
 */
import { bothHands, EQUIPMENT_SLOTS, fitsSlot, type EquipmentSlot, type Equipped, type ItemLike } from './equipment.ts';

/**
 * Where "Equip" in an item's details puts it: the first free slot it fits,
 * the main hand before the off hand; with none free the item takes the place
 * of what is there. The off hand gets a weapon only when both are Light.
 * Null for items that are not worn.
 */
export function slotFor(item: ItemLike, equipped: Equipped, itemOf: (ref: string) => ItemLike): EquipmentSlot | null {
  const fits = EQUIPMENT_SLOTS.filter((slot) => fitsSlot(item, slot)).sort((a, b) => Number(a === 'offHand') - Number(b === 'offHand'));
  const light = (one: ItemLike) => !!one?.data.weapon?.properties.includes('light');
  const main = equipped.mainHand ? itemOf(equipped.mainHand.ref) : null;
  const free = fits.filter((slot) => {
    if (equipped[slot]) return false;
    if (slot !== 'offHand') return true;
    if (bothHands(equipped, itemOf)) return false;
    return !item?.data.weapon || !fits.includes('mainHand') || (light(item) && light(main));
  });
  return free[0] ?? fits[0] ?? null;
}
