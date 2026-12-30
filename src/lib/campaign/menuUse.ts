/**
 * How often a member opens the areas of a campaign, so the phone's bar can
 * show what they use often first. Stays in this browser: plain counts without
 * times, per campaign and role, deleted on signing out and when the setting
 * "menu order" is switched off. Nothing of it is ever sent.
 *
 * The bar never changes during a visit: opening an area only prepares the
 * order of the next one (`next`). CampaignMenu.astro applies it before the first
 * paint with a script that can't import anything and knows the keys of menuUseStore.ts.
 */
import { AREA_EMBLEMS, type CampaignArea } from './modules';
import { MENU_USE_KEY, menuUseForgotten } from './menuUseStore';
import { hasOnly, isObject } from '../validate';

const CAMPAIGNS_MAX = 30;
/** Beyond this many openings all counts are halved, so new habits can win */
const OPENINGS_MAX = 300;

export interface CampaignMenuUse {
  counts: Partial<Record<CampaignArea, number>>;
  next: CampaignArea[];
}

export interface MenuUse {
  /** Account the counts belong to; another one in this browser starts anew */
  owner: string;
  campaigns: Record<string, CampaignMenuUse>;
}

/** Names areas had in earlier menus: what was counted for them goes on */
const FORMER_AREAS: Record<string, CampaignArea | null> = { players: 'characters', materials: null };
const areaOf = (name: string): CampaignArea | null | undefined => (isArea(name) ? name : Object.hasOwn(FORMER_AREAS, name) ? FORMER_AREAS[name] : undefined);

const isArea = (value: unknown): value is CampaignArea => typeof value === 'string' && Object.hasOwn(AREA_EMBLEMS, value);

function parseCampaign(value: unknown): CampaignMenuUse | null {
  if (!isObject(value) || !hasOnly(value, ['counts', 'next']) || !isObject(value.counts) || !Array.isArray(value.next)) return null;
  const counts: CampaignMenuUse['counts'] = {};
  for (const [name, count] of Object.entries(value.counts)) {
    const area = areaOf(name);
    if (area === undefined || typeof count !== 'number' || !Number.isInteger(count) || count < 0 || count > OPENINGS_MAX) return null;
    if (area) counts[area] = Math.min(OPENINGS_MAX, (counts[area] ?? 0) + count);
  }
  const next = value.next.map((name: unknown) => (typeof name === 'string' ? areaOf(name) : undefined));
  if (next.includes(undefined) || new Set(value.next).size !== value.next.length) return null;
  return { counts, next: [...new Set(next.flatMap((area) => area ?? []))] };
}

/** The stored counts of this account; anything unexpected starts anew */
export function parseMenuUse(raw: string | null, owner: string): MenuUse {
  const empty: MenuUse = { owner, campaigns: {} };
  let value: unknown;
  try {
    value = JSON.parse(raw ?? 'null');
  } catch {
    return empty;
  }
  if (!isObject(value) || !hasOnly(value, ['owner', 'campaigns']) || value.owner !== owner || !isObject(value.campaigns)) return empty;
  const campaigns: MenuUse['campaigns'] = {};
  for (const [key, entry] of Object.entries(value.campaigns)) {
    const campaign = parseCampaign(entry);
    if (!campaign) return empty;
    campaigns[key] = campaign;
  }
  return { owner, campaigns };
}

/** Clearly more often: single openings never make two areas swap back and forth */
const clearlyMore = (count: number, than: number) => count >= than * 1.5 + 3;

/** Moves every area before the first one used clearly less, so none used clearly more stands behind; the overview stays first */
export function reorder(order: readonly CampaignArea[], counts: CampaignMenuUse['counts']): CampaignArea[] {
  const result: CampaignArea[] = [];
  for (const area of order) {
    if (area === 'overview') continue;
    const at = result.findIndex((other) => clearlyMore(counts[area] ?? 0, counts[other] ?? 0));
    result.splice(at < 0 ? result.length : at, 0, area);
  }
  return order.includes('overview') ? ['overview', ...result] : result;
}

/** One more opening of `area`; `shown` is the order the bar has now */
export function countOpening(use: MenuUse, key: string, area: CampaignArea, shown: readonly CampaignArea[]): MenuUse {
  const { [key]: before, ...others } = use.campaigns;
  let counts = { ...before?.counts, [area]: (before?.counts[area] ?? 0) + 1 };
  if (Object.values(counts).reduce((sum, count) => sum + count, 0) > OPENINGS_MAX) {
    counts = Object.fromEntries(Object.entries(counts).map(([name, count]) => [name, Math.floor(count / 2)]));
  }
  // The campaign opened last stands last; the oldest ones go first
  const kept = Object.entries(others).slice(-(CAMPAIGNS_MAX - 1));
  return { owner: use.owner, campaigns: { ...Object.fromEntries(kept), [key]: { counts, next: reorder(shown, counts) } } };
}

/**
 * Counts the areas opened from the menu. `bar` is the phone's bar: it names
 * campaign, role and account and holds the areas in the order shown now.
 */
export function watchMenu(bar: HTMLElement): void {
  const { menuKey, menuOwner } = bar.dataset;
  if (!menuKey || !menuOwner) return;
  document.addEventListener('click', (event) => {
    const link = event.target instanceof Element ? event.target.closest<HTMLElement>('a[data-menu-area]') : null;
    const area = link?.dataset.menuArea;
    if (!isArea(area) || link?.hasAttribute('aria-current') || document.documentElement.dataset.menuOrder === 'fixed') return;
    const shown = [...bar.querySelectorAll<HTMLElement>('[data-menu-area]')].map((item) => item.dataset.menuArea).filter(isArea);
    try {
      if (menuUseForgotten()) return;
      const use = countOpening(parseMenuUse(localStorage.getItem(MENU_USE_KEY), menuOwner), menuKey, area, shown);
      localStorage.setItem(MENU_USE_KEY, JSON.stringify(use));
    } catch {
      // Storage unavailable: the order stays as it is
    }
  });
}
