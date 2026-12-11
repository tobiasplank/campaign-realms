/**
 * Inventory ledger of a campaign (plan 20261211_plan_campaign_dashboard_modules.md,
 * section 3, phase P2c). Pure functions; storage is in inventoryStore.ts.
 *
 * Sheets are signed by their owner, so gold and items a character gains or
 * loses in play are entries of the ledger (`campaign_inventory_entries`).
 * The sheet adds them to its starting equipment. One entry holds the change
 * of one character; its `id` lets clients drop copies the server might
 * replay.
 */
import type { InventoryEntry } from '../rules/srd521/types';

export const INVENTORY_VERSION = 1;

export const INVENTORY_LIMITS = {
  /** Copper pieces in one change and in a total (10 million gp) */
  coins: 1_000_000_000,
  items: 50,
  quantity: 10_000,
  name: 120,
  reason: 200,
} as const;

/** Who may create items without rules values (campaign rule `freeTextItems`) */
export const FREE_TEXT_ITEM_RULES = ['dm', 'everyone'] as const;
export type FreeTextItemRule = (typeof FREE_TEXT_ITEM_RULES)[number];

/**
 * One item of a change: a rules item (SRD or campaign content reference)
 * or free text without rules values. Negative quantities take items away.
 */
export type ItemChange = { ref: string; quantity: number } | { name: string; quantity: number };

export interface InventoryChange {
  v: typeof INVENTORY_VERSION;
  /** Unique per change; copies with the same id count once */
  id: string;
  characterId: string;
  /** Copper pieces to add (negative to take) */
  coins: number;
  items: ItemChange[];
  reason: string;
}

/** A line of the inventory after all changes */
export type HeldItem = { ref: string; quantity: number } | { name: string; quantity: number };

export interface Holdings {
  coins: number;
  items: HeldItem[];
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const REF = /^[a-z0-9:@._-]{1,200}$/i;
const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const isInt = (value: unknown, min: number, max: number): value is number => Number.isInteger(value) && (value as number) >= min && (value as number) <= max;

function parseItem(value: unknown): ItemChange | null {
  if (!isObject(value)) return null;
  const { ref, name, quantity } = value;
  if (!isInt(quantity, -INVENTORY_LIMITS.quantity, INVENTORY_LIMITS.quantity) || quantity === 0) return null;
  if (typeof ref === 'string' && name === undefined && REF.test(ref)) return { ref, quantity };
  if (typeof name === 'string' && ref === undefined) {
    const trimmed = name.trim();
    if (trimmed.length > 0 && trimmed.length <= INVENTORY_LIMITS.name) return { name: trimmed, quantity };
  }
  return null;
}

/** Checks a decrypted change; null when anything is off */
export function parseInventoryChange(value: unknown): InventoryChange | null {
  if (!isObject(value) || value.v !== INVENTORY_VERSION) return null;
  const { id, characterId, coins, items, reason } = value;
  if (typeof id !== 'string' || !UUID.test(id) || typeof characterId !== 'string' || !UUID.test(characterId)) return null;
  if (!isInt(coins, -INVENTORY_LIMITS.coins, INVENTORY_LIMITS.coins)) return null;
  if (typeof reason !== 'string' || reason.length > INVENTORY_LIMITS.reason) return null;
  if (!Array.isArray(items) || items.length > INVENTORY_LIMITS.items) return null;
  const parsed = items.map(parseItem);
  if (parsed.some((item) => item === null)) return null;
  if (coins === 0 && parsed.length === 0) return null;
  return { v: INVENTORY_VERSION, id, characterId, coins, items: parsed as ItemChange[], reason };
}

const itemKey = (item: HeldItem | ItemChange) => ('ref' in item ? `ref:${item.ref}` : `name:${item.name.toLocaleLowerCase()}`);

/**
 * The inventory after the changes, in order: the starting equipment of the
 * sheet plus every change of the character. Changes with the same id count
 * once. Coins and quantities never drop below zero; a line at zero goes.
 */
export function applyInventoryChanges(base: { items: readonly InventoryEntry[]; coins: number }, changes: readonly InventoryChange[]): Holdings {
  const lines = new Map<string, HeldItem>();
  for (const entry of base.items) {
    const key = `ref:${entry.item}`;
    const current = lines.get(key);
    lines.set(key, { ref: entry.item, quantity: (current?.quantity ?? 0) + entry.quantity });
  }
  let coins = base.coins;
  const seen = new Set<string>();
  for (const change of changes) {
    if (seen.has(change.id)) continue;
    seen.add(change.id);
    coins = Math.min(INVENTORY_LIMITS.coins, Math.max(0, coins + change.coins));
    for (const item of change.items) {
      const key = itemKey(item);
      const current = lines.get(key);
      const quantity = Math.max(0, (current?.quantity ?? 0) + item.quantity);
      if (quantity === 0) lines.delete(key);
      else lines.set(key, 'ref' in item ? { ref: item.ref, quantity } : { name: current && 'name' in current ? current.name : item.name, quantity });
    }
  }
  return { coins, items: [...lines.values()] };
}

/**
 * Splits copper pieces evenly over the recipients, in the order given. The
 * remainder goes to nobody (it stays with whoever gives); `remainder`
 * reports it.
 */
export function splitCoins(total: number, recipients: number): { each: number; remainder: number } {
  if (recipients <= 0 || total === 0) return { each: 0, remainder: total };
  const sign = total < 0 ? -1 : 1;
  const each = Math.floor(Math.abs(total) / recipients);
  return { each: each * sign, remainder: (Math.abs(total) - each * recipients) * sign };
}

/** Gold pieces as entered (up to two decimals) to copper pieces; null when invalid */
export function goldToCopper(gold: number | null): number | null {
  if (gold === null || !Number.isFinite(gold)) return null;
  const copper = Math.round(gold * 100);
  return Math.abs(copper) <= INVENTORY_LIMITS.coins ? copper : null;
}

/** Whether the role may create free-text items under the campaign rule */
export const mayCreateFreeText = (rule: FreeTextItemRule, isDm: boolean) => isDm || rule === 'everyone';
