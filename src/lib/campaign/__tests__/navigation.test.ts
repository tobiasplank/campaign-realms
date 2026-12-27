import { describe, expect, it } from 'vitest';
import { AREA_EMBLEMS, type RibbonArea } from '../modules';
import { barAreas, MENU_GROUPS, menuGroups, type AreaLinks } from '../navigation';

const ALL = Object.keys(AREA_EMBLEMS) as RibbonArea[];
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
});
