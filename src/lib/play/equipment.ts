/**
 * Worn and wielded items of a character (the paper doll on the inventory
 * tab). Putting armor on or a shield in the hand needs no DM approval, so
 * the slots live in the play state, not in the sheet.
 *
 * - Where an item fits comes from its use (src/lib/items/use.ts): body
 *   armor and clothes to `chest`, a Shield to `offHand`, weapons, foci and
 *   light sources to a hand (Two-Handed weapons only to `mainHand`, and
 *   they keep `offHand` empty), a Robe to `cloak`. Roleplay items (ink,
 *   paper) fit nowhere.
 * - Lamps and lanterns in a slot keep their fuel (`fuel`, hours left);
 *   dropping Oil on them refills them (`refuel`).
 * - Once a slot has been set, Armor Class counts only the worn armor and
 *   the Shield in hand (armorClass.ts); before that the sheet assumes the
 *   best combination, as it always did.
 */
import { ITEM_SLOTS, type ItemData } from '../srd/schema.ts';
import { itemUse } from '../items/use.ts';
import { isObject } from '../validate.ts';
import type { InventoryEntry } from '../rules/srd521/types.ts';

export const EQUIPMENT_SLOTS = ITEM_SLOTS;
export type EquipmentSlot = (typeof EQUIPMENT_SLOTS)[number];

/** One worn item: the item reference and, with item conditions, its stage */
export interface WornItem {
  ref: string;
  condition?: string;
  /** A Versatile weapon in the main hand held with both hands (its larger damage die) */
  grip?: 'two';
  /** A lamp or lantern: hours of fuel left */
  fuel?: number;
}

/** What is dragged on the sheet: an inventory line, the pack it comes from or the slot it leaves */
export interface DraggedLine extends WornItem {
  from?: string;
  fromSlot?: EquipmentSlot;
}

/** Drag data of the sheet (audit WP-21, F-A5-13); null for anything else dropped on it */
export function parseDraggedLine(value: unknown): DraggedLine | null {
  if (!isObject(value)) return null;
  const { ref, condition, grip, fuel, from, fromSlot, ...rest } = value;
  if (Object.keys(rest).length > 0 || typeof ref !== 'string' || !ref) return null;
  if (condition !== undefined && typeof condition !== 'string') return null;
  if (grip !== undefined && grip !== 'two') return null;
  if (fuel !== undefined && (typeof fuel !== 'number' || !Number.isFinite(fuel) || fuel < 0)) return null;
  if (from !== undefined && typeof from !== 'string') return null;
  const slot = fromSlot === undefined ? undefined : EQUIPMENT_SLOTS.find((entry) => entry === fromSlot);
  if (fromSlot !== undefined && !slot) return null;
  return {
    ref,
    ...(condition !== undefined ? { condition } : {}),
    ...(grip !== undefined ? { grip } : {}),
    ...(fuel !== undefined ? { fuel } : {}),
    ...(from !== undefined ? { from } : {}),
    ...(slot ? { fromSlot: slot } : {}),
  };
}

/** How a weapon is held: one hand, both hands, or either (Versatile) */
export type Handedness = 'one' | 'two' | 'versatile';

export function handednessOf(item: ItemLike): Handedness | null {
  const weapon = item?.data.weapon;
  if (!weapon) return item?.data.armor?.training === 'shield' ? 'one' : null;
  if (weapon.properties.includes('two-handed')) return 'two';
  return weapon.properties.includes('versatile') ? 'versatile' : 'one';
}

/** How an item is used up on the portrait (eat, drink, apply, throw, scatter); null when it isn't */
export const consumeOf = (item: ItemLike) => itemUse(item).consume ?? null;
export const isConsumable = (item: ItemLike): boolean => consumeOf(item) !== null;
/** Healing dice of a consumable (Potion of Healing: 2d4 + 2) */
export const healingOf = (item: ItemLike): string | null => consumeOf(item)?.heal ?? null;
/** Doses one item holds when it holds several (Restorative Ointment: 1d4 + 1); null: used up at once */
export const dosesOf = (item: ItemLike): string | null => consumeOf(item)?.doses ?? null;
/** Conditions a use ends (Restorative Ointment: Poisoned) */
export const curesOf = (item: ItemLike) => consumeOf(item)?.cures ?? [];

/** Whether `fuel` can refill the light source worn in `slot` */
export function canRefuel(equipped: Equipped, slot: EquipmentSlot, fuel: ItemLike, itemOf: (ref: string) => ItemLike): boolean {
  const worn = equipped[slot];
  const source = worn ? itemUse(itemOf(worn.ref)).light : undefined;
  return !!worn && !!source?.fuel && !!fuel?.ref && fuel.ref === source.fuel;
}

/** Fills the light source in `slot` (hours of one fuel item) */
export function refuel(equipped: Equipped, slot: EquipmentSlot, itemOf: (ref: string) => ItemLike): Equipped {
  const worn = equipped[slot];
  const hours = worn ? itemUse(itemOf(worn.ref)).light?.hours : undefined;
  return worn && hours ? { ...equipped, [slot]: { ...worn, fuel: hours } } : equipped;
}

/** Sets the hours of fuel left in the light source in `slot` */
export function setFuel(equipped: Equipped, slot: EquipmentSlot, hours: number): Equipped {
  const worn = equipped[slot];
  if (!worn) return equipped;
  const { fuel: _old, ...rest } = worn;
  return { ...equipped, [slot]: hours > 0 ? { ...rest, fuel: Math.round(hours * 10) / 10 } : rest };
}

/** Whether the weapon in the main hand is held with both hands (Two-Handed, or Versatile with a two-handed grip) */
export function bothHands(equipped: Equipped, itemOf: (ref: string) => ItemLike): boolean {
  const main = equipped.mainHand;
  if (!main) return false;
  const handed = handednessOf(itemOf(main.ref));
  return handed === 'two' || (handed === 'versatile' && main.grip === 'two');
}

/** Holds the Versatile weapon in the main hand with one or both hands; both hands clear the off hand */
export function setGrip(equipped: Equipped, grip: 'one' | 'two'): Equipped {
  const main = equipped.mainHand;
  if (!main) return equipped;
  const { grip: _old, ...rest } = main;
  const next: Equipped = { ...equipped, mainHand: grip === 'two' ? { ...rest, grip: 'two' } : rest };
  if (grip === 'two') delete next.offHand;
  return next;
}

export type Equipped = Partial<Record<EquipmentSlot, WornItem>>;

const REF = /^[a-z0-9:@._-]{1,200}$/i;
const STAGE = /^[a-z0-9][a-z0-9-]{0,39}$/i;

export type ItemLike = { ref?: string; data: ItemData } | null | undefined;

/** Whether an item may go into a slot (items without rules data, e.g. free text, fit nowhere) */
export function fitsSlot(item: ItemLike, slot: EquipmentSlot): boolean {
  return itemUse(item).slots?.includes(slot) ?? false;
}

/** A Two-Handed weapon in the main hand keeps the other hand free */
export const blocksOffHand = (item: ItemLike) => !!item?.data.weapon?.properties.includes('two-handed');

const sameLine = (a: WornItem, b: WornItem) => a.ref === b.ref && (a.condition ?? null) === (b.condition ?? null);

/**
 * Puts an item into a slot. The item leaves the slot it was in when there
 * is only one of it; a Two-Handed weapon clears the off hand, and a Shield
 * or weapon in the off hand clears a Two-Handed weapon in the main hand.
 */
export function equip(equipped: Equipped, slot: EquipmentSlot, item: WornItem, held: number, itemOf: (ref: string) => ItemLike): Equipped {
  const next: Equipped = { ...equipped };
  delete next[slot];
  // As many slots as the character holds of this line
  const others = EQUIPMENT_SLOTS.filter((other) => next[other] && sameLine(next[other]!, item));
  const leaving = others.slice(0, Math.max(0, others.length - (held - 1)));
  // A lantern moved from one hand to the other keeps its fuel
  const fuel = item.fuel ?? leaving.map((other) => next[other]?.fuel).find((hours) => hours !== undefined);
  for (const other of leaving) delete next[other];
  const grip = slot === 'mainHand' && item.grip === 'two' && handednessOf(itemOf(item.ref)) === 'versatile' ? { grip: 'two' as const } : {};
  next[slot] = { ref: item.ref, ...(item.condition ? { condition: item.condition } : {}), ...grip, ...(fuel !== undefined ? { fuel } : {}) };
  if (slot === 'mainHand' && bothHands(next, itemOf)) delete next.offHand;
  // Something in the off hand: a Two-Handed weapon leaves, a Versatile one goes back to one hand
  if (slot === 'offHand' && next.mainHand && bothHands(next, itemOf)) {
    if (blocksOffHand(itemOf(next.mainHand.ref))) delete next.mainHand;
    else next.mainHand = setGrip(next, 'one').mainHand;
  }
  return next;
}

export function unequip(equipped: Equipped, slot: EquipmentSlot): Equipped {
  const next = { ...equipped };
  delete next[slot];
  return next;
}

/**
 * The slots whose item the character still holds (traded, sold or worn out
 * items drop out). `held` counts a line (`<ref>|<stage>`). An item that
 * changed its condition stage (wear, repair, a Dungeon Master) stays in its
 * slot in the stage it is held in now: `restage` names the other lines of
 * the same item to fall back on.
 */
export function wornNow(equipped: Equipped | undefined, held: (item: WornItem) => number, restage?: (item: WornItem) => readonly WornItem[]): Equipped {
  const result: Equipped = {};
  const used = new Map<string, number>();
  const keyOf = (item: WornItem) => `${item.ref}|${item.condition ?? ''}`;
  const fits = (item: WornItem) => (used.get(keyOf(item)) ?? 0) < held(item);
  for (const slot of EQUIPMENT_SLOTS) {
    const item = equipped?.[slot];
    if (!item) continue;
    const alternative = fits(item) ? null : (restage?.(item) ?? []).find((line) => line.condition !== item.condition && fits(line));
    if (!fits(item) && !alternative) continue;
    const kept: WornItem = alternative ? { ...item, ...(alternative.condition ? { condition: alternative.condition } : {}) } : item;
    if (alternative && !alternative.condition) delete kept.condition;
    used.set(keyOf(kept), (used.get(keyOf(kept)) ?? 0) + 1);
    result[slot] = kept;
  }
  return result;
}

/** `wornNow` from the carried lines: the item stays in its slot when its stage changed */
export function wornFromLines(equipped: Equipped | undefined, lines: readonly InventoryEntry[], withStages: boolean): Equipped {
  return wornNow(
    equipped,
    (item) => heldCount(lines, item, withStages),
    (item) => lines.filter((line) => line.item === item.ref).map((line) => ({ ref: line.item, ...(line.condition ? { condition: line.condition } : {}) })),
  );
}

/** Strict parser of the stored slots; null for anything malformed */
export function parseEquipped(value: unknown): Equipped | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const result: Equipped = {};
  for (const [slot, item] of Object.entries(value)) {
    if (!(EQUIPMENT_SLOTS as readonly string[]).includes(slot)) return null;
    if (!isObject(item)) return null;
    const keys = Object.keys(item);
    const { ref, condition, grip, fuel } = item;
    if (!keys.every((key) => key === 'ref' || key === 'condition' || key === 'grip' || key === 'fuel')) return null;
    if (fuel !== undefined && (typeof fuel !== 'number' || !Number.isFinite(fuel) || fuel <= 0 || fuel > 24)) return null;
    if (typeof ref !== 'string' || !REF.test(ref)) return null;
    if (condition !== undefined && (typeof condition !== 'string' || !STAGE.test(condition))) return null;
    if (grip !== undefined && (grip !== 'two' || slot !== 'mainHand')) return null;
    result[slot as EquipmentSlot] = { ref, ...(condition ? { condition: condition as string } : {}), ...(grip ? { grip: 'two' as const } : {}), ...(typeof fuel === 'number' ? { fuel } : {}) };
  }
  return result;
}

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

/** What Armor Class counts as worn: the body armor, the Shield in hand and the other worn items */
export interface WornArmor {
  armor: WornItem | null;
  shield: WornItem | null;
  /** References of the items in the other slots, for their Armor Class bonus (Ring of Protection; plan 20261217_plan_srd_magic_items.md, M2) */
  others?: readonly string[];
}

export function wornArmor(equipped: Equipped, itemOf: (ref: string) => ItemLike): WornArmor {
  const off = equipped.offHand;
  const shield = off && itemOf(off.ref)?.data.armor?.training === 'shield' ? off : null;
  const others = EQUIPMENT_SLOTS.flatMap((slot) => {
    const item = equipped[slot];
    return item && slot !== 'chest' && item !== shield ? [item.ref] : [];
  });
  return { armor: equipped.chest ?? null, shield, ...(others.length > 0 ? { others } : {}) };
}

/** How many of a worn line the character carries (`lines`: the carried items) */
export const heldCount = (lines: readonly InventoryEntry[], item: WornItem, withStages: boolean): number =>
  lines.filter((line) => line.item === item.ref && (!withStages || (line.condition ?? null) === (item.condition ?? null))).reduce((sum, line) => sum + line.quantity, 0);

/** Armor Class input from the play state: null until the paper doll was used */
export function wornFromState(equipped: Equipped | undefined, lines: readonly InventoryEntry[], withStages: boolean, itemOf: (ref: string) => ItemLike): WornArmor | null {
  if (!equipped) return null;
  return wornArmor(wornFromLines(equipped, lines, withStages), itemOf);
}

/** What Armor Class assumes until the paper doll was used: the best armor and Shield */
export function assumedEquipped(sheet: { armorClass: { armor: string | null; shield: string | null; armorCondition?: string; shieldCondition?: string } }): Equipped {
  const ac = sheet.armorClass;
  return {
    ...(ac.armor ? { chest: { ref: ac.armor, ...(ac.armorCondition ? { condition: ac.armorCondition } : {}) } } : {}),
    ...(ac.shield ? { offHand: { ref: ac.shield, ...(ac.shieldCondition ? { condition: ac.shieldCondition } : {}) } } : {}),
  };
}

/**
 * Keeps the fuel of light sources that leave their slot: a Lamp put back
 * into the inventory remembers its hours in `stowed` (by item), and the next
 * one of that item put on without fuel takes them back. Moving from one hand
 * to the other keeps the fuel in the slot (`equip`), so it is not stowed.
 */
export function stowFuel(before: Equipped | undefined, after: Equipped, stowed: Record<string, number> | undefined): { equipped: Equipped; stowed: Record<string, number> } {
  const next: Equipped = { ...after };
  const store: Record<string, number> = { ...(stowed ?? {}) };
  const entering = EQUIPMENT_SLOTS.filter((slot) => next[slot] && next[slot]!.ref !== before?.[slot]?.ref);
  const leaving = EQUIPMENT_SLOTS.filter((slot) => before?.[slot] && before[slot]!.ref !== next[slot]?.ref);
  for (const slot of leaving) {
    const item = before![slot]!;
    const moved = entering.findIndex((other) => next[other]!.ref === item.ref && next[other]!.fuel === item.fuel);
    if (moved >= 0) {
      entering.splice(moved, 1);
      continue;
    }
    if (item.fuel !== undefined) store[item.ref] = item.fuel;
    else if (store[item.ref] !== undefined && !EQUIPMENT_SLOTS.some((other) => next[other]?.ref === item.ref)) store[item.ref] = 0;
  }
  for (const slot of entering) {
    const item = next[slot]!;
    const hours = store[item.ref];
    if (item.fuel !== undefined || hours === undefined) continue;
    next[slot] = hours > 0 ? { ...item, fuel: hours } : item;
    delete store[item.ref];
  }
  return { equipped: next, stowed: store };
}
