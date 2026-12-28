/**
 * The campaign menu: which areas stand in which group and in which order the
 * phone's bar starts. This list is the only place to change either; the
 * sidebar, the phone's tiles and its bar are all drawn from it.
 */
import type { CampaignModules } from '../../types/database.types';
import { campaignPath } from './invites';
import type { RibbonArea } from './modules';

export type MenuGroupId = 'campaign' | 'adventure' | 'world' | 'manage';

export interface MenuGroup {
  id: MenuGroupId;
  areas: readonly RibbonArea[];
}

/** The first group has no heading in the sidebar and can't be collapsed */
export const MENU_GROUPS: readonly MenuGroup[] = [
  { id: 'campaign', areas: ['overview', 'players', 'logs'] },
  { id: 'adventure', areas: ['encounters', 'journal', 'materials', 'shops', 'planning'] },
  { id: 'world', areas: ['world', 'codex'] },
  { id: 'manage', areas: ['content', 'settings'] },
];

/** Bar of the phone; the overview always comes first */
const BAR_START: Record<'dm' | 'player', readonly RibbonArea[]> = {
  dm: ['overview', 'encounters', 'materials', 'codex', 'world', 'planning', 'players', 'journal', 'shops', 'content', 'settings', 'logs'],
  player: ['overview', 'players', 'materials', 'encounters', 'journal', 'shops', 'world', 'codex', 'logs', 'planning', 'content', 'settings'],
};

/**
 * The tabs of "Handouts" (plan 20261221_plan_next_stage/07b): pages of their
 * own that share one menu entry and the bar above them (`MaterialsHeader`).
 */
export const MATERIAL_TABS = ['table', 'pictures', 'quests', 'documents', 'maps'] as const satisfies readonly RibbonArea[];
export type MaterialTab = (typeof MATERIAL_TABS)[number];

const MATERIAL_MODULES: Record<MaterialTab, keyof CampaignModules> = { table: 'presentation', pictures: 'presentation', quests: 'quests', documents: 'handouts', maps: 'battlemaps' };

export const isMaterialTab = (area: RibbonArea | undefined): area is MaterialTab => MATERIAL_TABS.some((tab) => tab === area);

/** Tabs only DM roles have */
const DM_TABS: readonly MaterialTab[] = ['pictures'];

/** Address of every tab whose module is on and which the member may open */
export const materialLinks = (publicId: string, modules: CampaignModules, isDm: boolean): Partial<Record<MaterialTab, string>> =>
  Object.fromEntries(MATERIAL_TABS.filter((tab) => modules[MATERIAL_MODULES[tab]] && (isDm || !DM_TABS.includes(tab))).map((tab) => [tab, `${campaignPath(publicId)}/${tab}`]));

/** The menu entry a page stands under */
export const menuArea = (area: RibbonArea | undefined): RibbonArea | undefined => (isMaterialTab(area) ? 'materials' : area);

/** Where this browser keeps the tab opened last, which the menu entry opens again */
export const MATERIAL_TAB_KEY = 'realm:materials-tab';

/** Address of every area this member may open; the others are missing */
export type AreaLinks = Partial<Record<RibbonArea, string>>;

/** The groups with the areas the member may open, empty groups left out */
export function menuGroups(links: AreaLinks): MenuGroup[] {
  return MENU_GROUPS.map(({ id, areas }) => ({ id, areas: areas.filter((area) => links[area]) })).filter(({ areas }) => areas.length > 0);
}

/** Every area the member may open, once, in the order the bar starts with */
export function barAreas(links: AreaLinks, isDm: boolean): RibbonArea[] {
  return BAR_START[isDm ? 'dm' : 'player'].filter((area) => links[area]);
}
