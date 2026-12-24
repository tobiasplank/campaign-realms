/**
 * Remembers in this tab which text item a DM role is about to replace while
 * they are on another page (plan 20261221_plan_next_stage/06_text_items.md,
 * phase 3): making a new item, or coming from an NPC's inventory. Names never
 * go into an address ([SEC-1]).
 */
import { hasOnly, isObject, isText, UUID } from '../validate';
import { INVENTORY_LIMITS } from '../campaign/inventory';
import { storeHandoff, takeHandoff } from '../ui/handoff';

export interface WaitingTextItem {
  mode: 'replace' | 'prepare';
  held: { holder: string; name: string; mark: string }[];
}

const LENGTH_MAX = 1000;
/** Making a new item may take a while */
const AGE_MAX_MS = 3 * 60 * 60 * 1000;
const target = (campaignId: string) => `text-item:${campaignId}`;

export const rememberTextItem = (campaignId: string, waiting: WaitingTextItem): void => storeHandoff(target(campaignId), JSON.stringify(waiting), LENGTH_MAX);

export function parseWaitingTextItem(value: unknown): WaitingTextItem | null {
  if (!isObject(value) || !hasOnly(value, ['mode', 'held']) || (value.mode !== 'replace' && value.mode !== 'prepare') || !Array.isArray(value.held)) return null;
  const held = value.held.map((entry) =>
    isObject(entry) && hasOnly(entry, ['holder', 'name', 'mark']) && typeof entry.holder === 'string' && UUID.test(entry.holder.replace(/^party:/, '')) && isText(entry.name, INVENTORY_LIMITS.name) && typeof entry.mark === 'string' && /^([0-9a-f]{14})?$/.test(entry.mark)
      ? { holder: entry.holder, name: entry.name, mark: entry.mark }
      : null,
  );
  return held.includes(null) ? null : { mode: value.mode, held: held as WaitingTextItem['held'] };
}

export function takeTextItem(campaignId: string): WaitingTextItem | null {
  const stored = takeHandoff(target(campaignId), LENGTH_MAX, undefined, undefined, AGE_MAX_MS);
  if (!stored) return null;
  try {
    return parseWaitingTextItem(JSON.parse(stored));
  } catch {
    return null;
  }
}
