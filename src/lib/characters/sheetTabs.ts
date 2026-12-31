/**
 * How the parts of a character sheet stand in its tabs (redesign, stage 6):
 * seven parts in at most six tabs, because features and the person share one.
 * Views that show only some parts leave parts out, not tabs; a tab stands
 * there as long as one of its parts does. Pure, without React.
 */
import { isUuid } from '../validate';

export const SHEET_PARTS = ['abilities', 'actions', 'spells', 'inventory', 'features', 'persona', 'companions'] as const;
export type SheetPart = (typeof SHEET_PARTS)[number];
export type SheetTab = Exclude<SheetPart, 'persona'>;

export interface SheetTabView {
  id: SheetTab;
  parts: readonly SheetPart[];
  /** The part that names the tab: a tab that shows only the person is called after it */
  name: SheetPart;
}

const isPart = (value: string): value is SheetPart => SHEET_PARTS.some((part) => part === value);

export const tabOfPart = (part: SheetPart): SheetTab => (part === 'persona' ? 'features' : part);

/** The tabs of the parts that are there, in their order */
export function sheetTabs(available: readonly SheetPart[]): SheetTabView[] {
  const tabs = new Map<SheetTab, SheetPart[]>();
  for (const part of SHEET_PARTS) {
    if (!available.includes(part)) continue;
    const tab = tabOfPart(part);
    tabs.set(tab, [...(tabs.get(tab) ?? []), part]);
  }
  return [...tabs].map(([id, parts]) => ({ id, parts, name: parts[0] ?? id }));
}

const TRADE_HASH = '#trade-';

/** Address of a trade in the inventory of a sheet: the window opens at it once */
export const tradeHash = (tradeId: string): string => `${TRADE_HASH}${tradeId}`;

/** The trade an address names, null for anything else */
export function tradeFromHash(hash: string): string | null {
  const id = hash.startsWith(TRADE_HASH) ? hash.slice(TRADE_HASH.length) : '';
  return isUuid(id) ? id : null;
}

/** The tab an address names; addresses from before the parts shared a tab (`#persona`) still open it */
export function tabFromHash(hash: string, tabs: readonly SheetTabView[]): SheetTab | null {
  const part = tradeFromHash(hash) ? 'inventory' : hash.replace(/^#/, '');
  if (!isPart(part)) return null;
  const tab = tabOfPart(part);
  return tabs.some((view) => view.id === tab) ? tab : null;
}

/** Hits of a search per tab: it counts them per part, and only parts that are there */
export function hitsPerTab(counts: ReadonlyMap<string, number>, tabs: readonly SheetTabView[]): Map<SheetTab, number> {
  return new Map(tabs.map((tab) => [tab.id, tab.parts.reduce((sum, part) => sum + (counts.get(part) ?? 0), 0)]));
}
