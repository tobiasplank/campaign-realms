import { describe, expect, it } from 'vitest';
import { AREA_EMBLEMS, DEFAULT_CAMPAIGN_MODULES } from '../modules';
import { barEntries, menuCategories, playersArea } from '../navigation';

const dm = { publicId: 'ab12', modules: DEFAULT_CAMPAIGN_MODULES, isDm: true, canManage: true, characters: ['ylva'] };
const player = { ...dm, isDm: false, canManage: false, characters: ['edda'] };
const areas = (menu: ReturnType<typeof menuCategories>) => menu.flatMap(({ entries }) => entries.map(({ area }) => area));
const DM_ONLY = ['content', 'distribution', 'pictures', 'planning', 'settings'];

describe('campaign menu', () => {
  it('holds every area once, at most six in a category', () => {
    const all = areas(menuCategories(dm));
    expect([...all].sort()).toEqual(Object.keys(AREA_EMBLEMS).sort());
    for (const { entries } of [...menuCategories(dm), ...menuCategories(player)]) expect(entries.length).toBeLessThanOrEqual(6);
  });

  it('keeps what only DM roles do from players', () => {
    const own = areas(menuCategories(player));
    expect([...own, ...DM_ONLY].sort()).toEqual(Object.keys(AREA_EMBLEMS).sort());
    expect(menuCategories(player).map(({ id }) => id)).toEqual(['overview', 'character', 'play', 'adventure', 'world', 'group']);
  });

  it('shows leaders of a party where they hand out', () => {
    const led = (ledParties: string[]) => menuCategories({ ...player, ledParties }).flatMap(({ entries }) => entries).find(({ area }) => area === 'distribution')?.href;
    expect([led([]), led(['p1']), led(['p1', 'p2'])]).toEqual([undefined, '/campaigns/ab12/players/distribute?party=p1', '/campaigns/ab12/players']);
  });

  it('leaves out modules that are off, and categories without an entry', () => {
    const modules = { ...DEFAULT_CAMPAIGN_MODULES, encounters: false, presentation: false, battlemaps: false, codex: false };
    const menu = menuCategories({ ...player, modules, characters: [] });
    expect(menu.map(({ id }) => id)).toEqual(['overview', 'adventure', 'world', 'group']);
    expect(menu.find(({ id }) => id === 'world')?.entries.map(({ href }) => href)).toEqual(['/campaigns/ab12/world', '/campaigns/ab12/world?view=calendar']);
  });

  it('keeps the settings to who may change them and names every own character', () => {
    expect(areas(menuCategories({ ...dm, canManage: false }))).not.toContain('settings');
    const own = menuCategories({ ...player, characters: ['edda', 'siv'] }).find(({ id }) => id === 'character');
    expect(own?.entries.map(({ key, href }) => [key, href])).toEqual([['character-edda', '/characters/edda'], ['character-siv', '/characters/siv']]);
  });

  it('shows every area once in the bar and starts with the overview', () => {
    for (const reader of [dm, player]) {
      const menu = menuCategories(reader);
      const bar = barEntries(menu, reader.isDm).map(({ area }) => area);
      expect([...bar].sort()).toEqual([...areas(menu)].sort());
      expect(bar[0]).toBe('overview');
    }
    expect(barEntries(menuCategories(player), false).slice(0, 4).map(({ area }) => area)).toEqual(['overview', 'character', 'encounters', 'documents']);
  });

  it('knows the area of a tab of the player management, old names included', () => {
    expect([null, 'members', 'fingerprints', 'npcs', 'distribution', 'parties'].map(playersArea)).toEqual(['characters', 'members', 'members', 'npcs', 'distribution', 'characters']);
  });
});
