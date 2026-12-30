/**
 * The campaign menu by task (plan
 * documentation/20261230_plan_redesign_foundation.md): which area stands in
 * which category, and what the phone's bar starts with. This list is the only
 * place to change either; the header, the phone's menu and its bar are all
 * drawn from it.
 */
import type { CampaignModules } from '../../types/database.types';
import { characterPath } from '../characters/paths';
import type { IconName } from '../icons/registry.generated';
import { campaignPath } from './invites';
import type { CampaignArea } from './modules';

export type MenuCategoryId = 'overview' | 'character' | 'play' | 'adventure' | 'world' | 'group' | 'lead';

/** One link of the menu; `key` tells several own characters apart */
export interface MenuEntry {
  area: CampaignArea;
  key: string;
  href: string;
}

export interface MenuCategory {
  id: MenuCategoryId;
  entries: readonly MenuEntry[];
}

/** What stands on the phone beside a category that opens */
export const CATEGORY_ICONS: Record<MenuCategoryId, IconName> = {
  overview: 'area-overview',
  character: 'user',
  play: 'area-encounters',
  adventure: 'area-quests',
  world: 'area-world',
  group: 'users',
  lead: 'crown',
};

/** At most six per category. A DM's own character stands first in the group, a player's is a place of its own */
const CATEGORIES: readonly { id: MenuCategoryId; dm: readonly CampaignArea[]; player: readonly CampaignArea[] }[] = [
  { id: 'overview', dm: ['overview'], player: ['overview'] },
  { id: 'character', dm: [], player: ['character'] },
  { id: 'play', dm: ['encounters', 'table', 'maps', 'pictures'], player: ['encounters', 'table', 'maps'] },
  { id: 'adventure', dm: ['quests', 'journal', 'documents', 'shops', 'planning'], player: ['quests', 'journal', 'documents', 'shops'] },
  { id: 'world', dm: ['world', 'codex', 'calendar'], player: ['world', 'codex', 'calendar'] },
  { id: 'group', dm: ['character', 'characters', 'npcs', 'distribution', 'members', 'logs'], player: ['characters', 'npcs', 'distribution', 'members', 'logs'] },
  { id: 'lead', dm: ['content', 'settings'], player: [] },
];

/** The phone's bar shows the first of these the member may open; what is opened often moves forward (menuUse.ts) */
const BAR_START: Record<'dm' | 'player', readonly CampaignArea[]> = {
  dm: ['overview', 'encounters', 'maps', 'quests', 'documents', 'characters', 'world', 'planning', 'codex', 'journal', 'table', 'shops', 'npcs', 'distribution', 'character', 'content', 'calendar', 'pictures', 'members', 'logs', 'settings'],
  player: ['overview', 'character', 'encounters', 'documents', 'quests', 'journal', 'maps', 'table', 'shops', 'codex', 'world', 'characters', 'npcs', 'calendar', 'distribution', 'members', 'logs'],
};

/** Places of the bar between its menu button and the chat */
export const BAR_PLACES = 4;

/** Areas that belong to a module; without it they are missing */
const AREA_MODULES: Partial<Record<CampaignArea, keyof CampaignModules>> = {
  encounters: 'encounters',
  table: 'presentation',
  pictures: 'presentation',
  maps: 'battlemaps',
  quests: 'quests',
  journal: 'journal',
  documents: 'handouts',
  shops: 'shops',
  planning: 'planning',
  codex: 'codex',
};

/** Areas that are not simply a page named after them */
const AREA_PATHS: Partial<Record<CampaignArea, string>> = {
  overview: '',
  characters: '/players',
  npcs: '/players?tab=npcs',
  distribution: '/players?tab=distribution',
  members: '/players?tab=members',
  calendar: '/world?view=calendar',
};

interface MenuOf {
  publicId: string;
  modules: CampaignModules;
  isDm: boolean;
  /** May change the campaign's settings */
  canManage: boolean;
  /** Players: the parties they lead, whose storage they hand out from */
  ledParties?: readonly string[];
  /** Public ids of the reader's own characters in the campaign */
  characters: readonly string[];
}

/** Address of an area in a campaign */
export const areaPath = (publicId: string, area: Exclude<CampaignArea, 'character'>): string => `${campaignPath(publicId)}${AREA_PATHS[area] ?? `/${area}`}`;

/** The categories with what the member may open; empty ones are left out. One with a single entry is that entry's link */
export function menuCategories({ publicId, modules, isDm, canManage, ledParties = [], characters }: MenuOf): MenuCategory[] {
  const entries = (area: CampaignArea): MenuEntry[] => {
    if (area === 'character') return characters.map((id) => ({ area, key: `character-${id}`, href: characterPath(id) }));
    if (area === 'distribution' && !isDm) {
      if (ledParties.length === 0) return [];
      // With several parties the choice is made at their storages
      const page = areaPath(publicId, 'characters');
      return [{ area, key: area, href: ledParties.length === 1 ? `${page}/distribute?party=${ledParties[0]}` : page }];
    }
    const needed = AREA_MODULES[area];
    if ((needed && !modules[needed]) || (area === 'settings' && !canManage)) return [];
    return [{ area, key: area, href: areaPath(publicId, area) }];
  };
  return CATEGORIES.map(({ id, dm, player }) => ({ id, entries: (isDm ? dm : player).flatMap(entries) })).filter(({ entries: found }) => found.length > 0);
}

/** Every area the member may open, once, in the order the bar starts with */
export function barEntries(categories: readonly MenuCategory[], isDm: boolean): MenuEntry[] {
  const all = categories.flatMap(({ entries }) => entries);
  return BAR_START[isDm ? 'dm' : 'player'].flatMap((area) => all.find((entry) => entry.area === area) ?? []);
}

/** The area a tab of the player management is (`?tab=`); tabs with old names stay with the characters */
export function playersArea(tab: string | null): CampaignArea {
  if (tab === 'members' || tab === 'fingerprints' || tab === 'advancement') return 'members';
  return tab === 'npcs' || tab === 'distribution' ? tab : 'characters';
}

/** Areas of the player management, which counts by itself what waits */
export const PLAYER_AREAS: readonly CampaignArea[] = ['characters', 'npcs', 'members'];

type Translate = (key: string) => string;

/** Name of an entry; own characters are named in the browser, which alone can read their sheets (MenuNames.tsx) */
export const entryName = (t: Translate, { area }: MenuEntry): string => t(area === 'character' ? 'campaignWorkspace.menu.ownCharacter' : `campaignWorkspace.menu.areas.${area}`);

const PLAYER_HINTS: readonly CampaignArea[] = ['table', 'characters', 'distribution', 'logs'];

/** One line below the name, in the header's panels */
export const entryHint = (t: Translate, { area }: MenuEntry, isDm: boolean): string => t(`campaignWorkspace.menu.${!isDm && PLAYER_HINTS.includes(area) ? 'hintsPlayer' : 'hints'}.${area}`);

/** Name of a category; one with a single entry is that entry */
export function categoryName(t: Translate, { id, entries }: MenuCategory): string {
  if (entries.length === 1) return entryName(t, entries[0]);
  return t(id === 'character' ? 'campaignWorkspace.menu.ownCharacters' : `campaignWorkspace.menu.categories.${id}`);
}
