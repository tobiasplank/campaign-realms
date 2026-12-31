/** While the characters are missing, "all" would leave some out without a word: the fog can be looked at, but not changed */
import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { en } from '../../../../i18n/en';
import '../../../../lib/icons/maps';
import { coveredMask } from '../../../../lib/maps/fog/mask';
import type { FogKeeper } from '../../../../lib/maps/fog/keeper';
import type { GroupFog } from '../../../../lib/maps/fog/store';
import type { MapTool } from '../../useCamera';
import { Fog, type FogGroups } from '../FogPage';

const view = vi.hoisted(() => ({ tool: null as unknown }));
vi.mock('../../MapView', () => ({
  default: ({ fog, children }: { fog: { tool: { current: unknown }; middle: { current: () => unknown } }; children: ReactNode }) => {
    fog.middle.current = () => ({ x: 20, y: 20 });
    view.tool = fog.tool;
    return <div>{children}</div>;
  },
}));

const t = en.mapFog;
const stroke = vi.fn();
const picture = { width: 200, height: 200 };
function open(groups: Partial<FogGroups>, fogs: string[] = []) {
  const keeper = { state: () => 'saved', pending: () => false, problem: () => null, fogs: () => fogs.map((group) => ({ group })), wanted: () => coveredMask(picture), stroke, canUndo: () => true } as unknown as FogKeeper<GroupFog>;
  const party = { key: 'p:p', name: 'Lanterns' };
  const all: FogGroups = { parties: [party], characters: [], choice: [party], unnamed: [], alone: [], missing: false, ...groups };
  const map = { payload: { title: 'Cellar', picture, fog: { look: 'mist' }, grid: null, cell: null, north: 0 } };
  const item = { title: 'Cellar', scene: { size: picture, start: { x: 0, y: 0 } }, grid: null, cell: null, marks: { places: [] }, open: null, views: null };
  const props = { lang: 'en', userId: 'u', publicId: 'p', access: { campaignId: 'c' }, item, open: { id: 'm', map }, records: [], graph: null, places: [], reload: async () => undefined, onClose: () => undefined } as unknown as Omit<Parameters<typeof Fog>[0], 'hand' | 'groups'>;
  const html = renderToStaticMarkup(<Fog {...props} hand={{ keeper, locked: [], version: 0 }} groups={all} />);
  return { html, tool: (view.tool as { current: MapTool }).current };
}
const enter = { key: 'Enter' } as KeyboardEvent;

describe('the fog tools', () => {
  beforeEach(() => stroke.mockClear());

  it('work with the characters', () => {
    const { html, tool } = open({});
    expect(html).toContain(t.tools.uncoverAll);
    expect(tool.down({ x: 20, y: 20 }, {} as PointerEvent)).toBe(true);
    expect(tool.key?.(enter as never)).toBe(true);
    expect(stroke).toHaveBeenCalledWith(['p:p'], expect.any(Function));
  });

  it('rest without the characters, and the page says why', () => {
    const { html, tool } = open({ missing: true });
    expect(html).toContain(t.page.playersMissing);
    expect(html).not.toContain(t.tools.uncoverAll);
    expect(tool.down({ x: 20, y: 20 }, {} as PointerEvent)).toBe(false);
    expect(tool.key?.(enter as never)).toBe(false);
    expect(stroke).not.toHaveBeenCalled();
    expect(html).toMatch(new RegExp(`<button[^>]*disabled=""[^>]*>(?:(?!</button>).)*${t.page.undo}</button>`));
  });

  it('never call the campaign empty while the characters are missing', () => {
    expect(open({ parties: [], choice: [], missing: true }).html).not.toContain(t.page.nobody.replaceAll('"', '&quot;'));
    expect(open({ parties: [], choice: [] }).html).toContain(t.page.nobody.replaceAll('"', '&quot;'));
  });

  it('mean everyone with "all", also a character whose name can’t be read', () => {
    const party = [{ key: 'p:p', name: 'Lanterns' }, { key: 'p:q', name: 'Owls' }];
    const { html, tool } = open({ parties: party, choice: party, unnamed: ['c:x', 'c:y', 'c:z'], alone: ['c:x', 'c:y'] }, ['p:p', 'c:x']);
    expect(html).toContain(t.page.leftOutOne.replace("'", '&#x27;'));
    tool.key?.(enter as never);
    expect(stroke).toHaveBeenCalledWith(['p:p', 'p:q', 'c:x'], expect.any(Function));
  });
});
