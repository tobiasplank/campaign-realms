import { describe, expect, it } from 'vitest';
import { AREA_EMBLEMS, type RibbonArea } from '../modules';
import { DEFAULT_CAMPAIGN_MODULES } from '../modules';
import { barAreas, isMaterialTab, materialLinks, menuArea, MENU_GROUPS, menuGroups, type AreaLinks } from '../navigation';

/** Tabs stand behind the entry they share */
const ALL = (Object.keys(AREA_EMBLEMS) as RibbonArea[]).filter((area) => !isMaterialTab(area));
const everything: AreaLinks = Object.fromEntries(ALL.map((area) => [area, `/${area}`]));
const sorted = (areas: readonly RibbonArea[]) => [...areas].sort();

describe('campaign menu', () => {
  it('holds every area exactly once', () => {
    expect(sorted(MENU_GROUPS.flatMap(({ areas }) => areas))).toEqual(sorted(ALL));
  });

  it('shows every area exactly once in the bar and starts with the overview', () => {
    for (const isDm of [true, false]) {
      const bar = barAreas(everything, isDm);
      expect(sorted(bar)).toEqual(sorted(ALL));
      expect(bar[0]).toBe('overview');
    }
  });

  it('leaves out what a member may not open, and groups without an entry', () => {
    const { planning: _planning, content: _content, settings: _settings, ...links } = everything;
    expect(menuGroups(links).map(({ id }) => id)).toEqual(['campaign', 'adventure', 'world']);
    expect(menuGroups(links).flatMap(({ areas }) => areas)).not.toContain('planning');
    expect(barAreas(links, false)).toHaveLength(ALL.length - 3);
  });

  it('gathers quests, documents and maps behind one entry, without the modules that are off', () => {
    const off = { ...DEFAULT_CAMPAIGN_MODULES, quests: false, battlemaps: false };
    expect(materialLinks('ab12', DEFAULT_CAMPAIGN_MODULES, true)).toEqual({ table: '/campaigns/ab12/table', pictures: '/campaigns/ab12/pictures', quests: '/campaigns/ab12/quests', documents: '/campaigns/ab12/documents', maps: '/campaigns/ab12/maps' });
    expect(Object.keys(materialLinks('ab12', off, true))).toEqual(['table', 'pictures', 'documents']);
    expect(materialLinks('ab12', { ...off, handouts: false, presentation: false }, true)).toEqual({});
    expect([menuArea('maps'), menuArea('world'), menuArea(undefined)]).toEqual(['materials', 'world', undefined]);
  });

  it('keeps the pictures of scenes to DM roles', () => {
    expect(Object.keys(materialLinks('ab12', DEFAULT_CAMPAIGN_MODULES, false))).toEqual(['table', 'quests', 'documents', 'maps']);
  });
});
