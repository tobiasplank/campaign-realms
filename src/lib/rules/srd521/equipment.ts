/**
 * Starting equipment: the chosen options of class and background (items or
 * coins) plus items bought with the coins. Packs are unpacked into their
 * contents, ammunition is counted in pieces.
 */
import type { LocalizedText } from '../../srd/content.ts';
import type { ResolvedBuild } from './choices.ts';
import type { RulesContent } from './content.ts';
import { isFormerRef } from './references.ts';
import type { InventoryEntry, Issue } from './types.ts';

export const MAX_PURCHASE_QUANTITY = 999;

class Inventory {
  readonly entries: InventoryEntry[] = [];
  private readonly content: RulesContent;

  constructor(content: RulesContent) {
    this.content = content;
  }

  add(value: string, quantity: number, note?: LocalizedText, depth = 0): void {
    const item = this.content.get('item', value);
    if (!item) return;
    if (item.data.contents && depth === 0) {
      for (const part of item.data.contents) this.add(part.item, part.quantity * quantity, undefined, depth + 1);
      return;
    }
    const pieces = quantity * (item.data.bundle?.quantity ?? 1);
    const existing = note ? undefined : this.entries.find((entry) => entry.item === item.ref && !entry.note);
    if (existing) existing.quantity += pieces;
    else this.entries.push({ item: item.ref, quantity: pieces, ...(note ? { note } : {}) });
  }
}

export interface StartingEquipment {
  items: InventoryEntry[];
  /** Coins left in copper pieces (negative if the purchases cost too much) */
  coins: number;
  /** Coins before purchases */
  budget: number;
  spent: number;
}

export function startingEquipment(resolved: ResolvedBuild, content: RulesContent): StartingEquipment {
  const inventory = new Inventory(content);
  let budget = 0;
  for (const { source, option } of resolved.equipment) {
    budget += option.coins;
    const toolPick = resolved.picks.get(`${source}.tools.0`)?.[0];
    option.items.forEach((entry, index) => {
      if ('item' in entry) {
        inventory.add(entry.item, entry.quantity, entry.note);
        return;
      }
      const pick = entry.matchesToolChoice && toolPick ? toolPick : resolved.picks.get(`${source}.equipment.${option.key}.${index}`)?.[0];
      if (pick) inventory.add(pick, entry.quantity);
    });
  }
  let spent = 0;
  for (const purchase of resolved.build.purchases) {
    const item = content.get('item', purchase.item);
    if (!item || !Number.isInteger(purchase.quantity) || purchase.quantity < 1) continue;
    spent += (item.data.cost ?? 0) * purchase.quantity;
    inventory.add(item.ref, purchase.quantity);
  }
  return { items: inventory.entries, coins: budget - spent, budget, spent };
}

export function validatePurchases(resolved: ResolvedBuild, content: RulesContent, issues: Issue[]): void {
  resolved.build.purchases.forEach((purchase, index) => {
    const path = `purchases.${index}`;
    const item = content.get('item', purchase.item);
    if (isFormerRef(purchase.item)) issues.push({ severity: 'incomplete', code: 'content.former', path, params: { ref: purchase.item } });
    else if (!item) issues.push({ severity: 'error', code: 'content.unknown', path, params: { ref: purchase.item } });
    // Magic items of the SRD's "Magic Items A–Z" are found or awarded, not bought with the starting gold (plan 20261217_plan_srd_magic_items.md)
    else if (item.data.cost === undefined || item.category === 'magic_item') issues.push({ severity: 'error', code: 'purchase.not-for-sale', path, params: { ref: item.ref } });
    if (!Number.isInteger(purchase.quantity) || purchase.quantity < 1 || purchase.quantity > MAX_PURCHASE_QUANTITY) {
      issues.push({ severity: 'error', code: 'purchase.quantity-invalid', path, params: { max: MAX_PURCHASE_QUANTITY } });
    }
  });
  const { coins, spent, budget } = startingEquipment(resolved, content);
  if (coins < 0) issues.push({ severity: 'error', code: 'purchase.insufficient-coins', path: 'purchases', params: { spent, budget } });
}
