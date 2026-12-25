/**
 * The campaign menu: which areas stand in which group and in which order the
 * phone's bar starts. This list is the only place to change either; the
 * sidebar, the phone's tiles and its bar are all drawn from it.
 */
import type { RibbonArea } from './modules';

export type MenuGroupId = 'campaign' | 'adventure' | 'world' | 'manage';

export interface MenuGroup {
  id: MenuGroupId;
  areas: readonly RibbonArea[];
}

/** The first group has no heading in the sidebar and can't be collapsed */
export const MENU_GROUPS: readonly MenuGroup[] = [
  { id: 'campaign', areas: ['overview', 'players', 'logs'] },
  { id: 'adventure', areas: ['encounters', 'quests', 'journal', 'documents', 'shops', 'planning'] },
  { id: 'world', areas: ['world', 'maps', 'codex'] },
  { id: 'manage', areas: ['content', 'settings'] },
];

/** Bar of the phone; the overview always comes first */
const BAR_START: Record<'dm' | 'player', readonly RibbonArea[]> = {
  dm: ['overview', 'encounters', 'maps', 'codex', 'world', 'quests', 'planning', 'players', 'journal', 'documents', 'shops', 'content', 'settings', 'logs'],
  player: ['overview', 'players', 'quests', 'encounters', 'journal', 'documents', 'maps', 'shops', 'world', 'codex', 'logs', 'planning', 'content', 'settings'],
};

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
