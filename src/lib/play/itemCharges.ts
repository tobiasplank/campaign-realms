/**
 * Charges of magic items (Staff, Wand) as play resources: a counter per
 * carried item with charges in the play state's uses, regained on rests.
 */
import type { RulesContent } from '../rules/srd521/content';
import type { ItemData } from '../srd/schema';
import type { LocalizedText } from '../srd/content';
import type { CounterRecharge } from '../srd/schema';

/** Key of an item's charges in the play state's uses */
export const itemChargesKey = (ref: string): string => `item:${ref}`;

/** Resource shape of the play state (see PlayResource in state.ts) */
interface ChargeResource {
  key: string;
  name: LocalizedText;
  max: number;
  recharge: CounterRecharge;
  regain?: string;
}

/** Item charges as play resources (regained on rests like class counters) */
export function itemChargeResources(carried: readonly { item: string }[], content: RulesContent): ChargeResource[] {
  const resources: ChargeResource[] = [];
  for (const line of carried) {
    const item = content.get('item', line.item);
    const charges = (item?.data as ItemData | undefined)?.charges;
    const key = itemChargesKey(line.item);
    if (!item || !charges || resources.some((entry) => entry.key === key)) continue;
    resources.push({ key, name: item.name, max: charges.max, recharge: charges.recharge, ...(charges.regain ? { regain: charges.regain } : {}) });
  }
  return resources;
}

