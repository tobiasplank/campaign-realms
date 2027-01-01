/** The hook of an open drawing with a stand-in for React: what it does when somebody is no DM any more */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fakePage } from '../../../play/__tests__/fakeReact';
import { DrawingRequestError } from '../../../../lib/maps/drawing/client';
import { openDrawing, type SaveState } from '../../../../lib/maps/drawing/saving';
import { partsOf, setPart } from '../../../../lib/maps/drawing/merge';
import { setSettings } from '../../../../lib/maps/drawing/settings';
import { barrel } from '../../../../lib/maps/drawing/__tests__/examples';
import { server } from '../../../../lib/maps/drawing/__tests__/pieceServer';
import { turn } from '../../../../lib/crypto/__tests__/packingInStep';
import type { MapAccess } from '../../OpenMapPage';

const current = vi.hoisted(() => ({ page: null as { hooks: Record<string, (...args: never[]) => unknown> } | null, heard: new Map<string, () => void>() }));
vi.mock('react', async (original) => {
  const real = await original<Record<string, unknown>>();
  const names = ['useMemo', 'useCallback', 'useRef', 'useState', 'useEffect'];
  return { ...real, ...Object.fromEntries(names.map((name) => [name, (...args: never[]) => current.page!.hooks[name](...args)])) };
});
vi.mock('../../../../lib/crypto/packing', () => import('../../../../lib/crypto/__tests__/packingInStep'));
vi.mock('../../../../lib/realtime/useRealtime', () => ({ useRealtime: (_: string, [table]: string[], onChange: () => void) => void current.heard.set(table, onChange) }));
const shared = vi.hoisted(() => ({ stopped: [] as boolean[] }));
vi.mock('../useTogether', () => ({
  useTogether: (...args: unknown[]) => {
    shared.stopped.push(args[3] === true);
    return { peers: [], broken: false, changed: () => undefined };
  },
}));
const { useDrawing } = await import('../useDrawing');

describe('an open drawing', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('says at once that nothing is stored any more when the role is gone, without another stroke', async () => {
    vi.stubGlobal('document', Object.assign(new EventTarget(), { visibilityState: 'visible' }));
    vi.stubGlobal('window', new EventTarget());
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { store } = server();
    let dm = true;
    let told: (state: SaveState) => void = () => undefined;
    const settings = setSettings(null, { title: 'Old cellar', x: 0, y: 0, width: 40, height: 30, ground: 'meadow@1', cell: null, grid: null }, 'a'.repeat(16));
    const saver = await openDrawing(
      { ...store, load: async (known) => (dm ? store.load(known) : Promise.reject(new DrawingRequestError(403, ''))) },
      { onState: (state) => told(state) },
    );
    const listen = (listener: { state: (state: SaveState) => void }) => {
      told = listener.state;
      return () => undefined;
    };
    const page = fakePage();
    current.page = page;
    const access = { campaignId: 'campaign' } as MapAccess;
    const problem = () => {
      let found: SaveState['problem'] = null;
      page.render(() => void (found = useDrawing(access, 'drawing', { saver, settings, listen }, { onLost: () => undefined, onBusy: () => undefined }).saved.problem));
      return found;
    };
    expect(problem()).toBeNull();
    // Somebody else joined: nothing changes here
    current.heard.get('campaign_members')?.();
    await saver.refresh();
    expect(problem()).toBeNull();
    dm = false;
    current.heard.get('campaign_members')?.();
    await turn();
    expect(problem()).toBe('stopped');
    // Neither is anything shared with the others then
    expect(shared.stopped.at(-1)).toBe(true);
    saver.close();
  });

  it('stores what others have drawn when a role changes, also what arrives a moment later, and when the page closes', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    vi.stubGlobal('document', Object.assign(new EventTarget(), { visibilityState: 'visible' }));
    const window = new EventTarget();
    vi.stubGlobal('window', window);
    const { store } = server();
    const settings = setSettings(null, { title: 'Old cellar', x: 0, y: 0, width: 40, height: 30, ground: 'meadow@1', cell: null, grid: null }, 'a'.repeat(16));
    const saver = await openDrawing(store);
    const page = fakePage();
    current.page = page;
    const [access, listen] = [{ campaignId: 'campaign' } as MapAccess, () => () => undefined];
    page.render(() => void useDrawing(access, 'drawing', { saver, settings, listen }, { onLost: () => undefined, onBusy: () => undefined }));
    const heard = (number: number) => saver.hear([setPart(new Map(), barrel(number), 'b'.repeat(16))], null, 'gone');
    const stored = async (count: number) => {
      for (let round = 0; round < 500 && saver.state().unsaved; round += 1) {
        vi.advanceTimersByTime(1);
        await turn();
      }
      expect([partsOf((await openDrawing(store)).current().drawing).length, saver.state().unsaved]).toEqual([count, false]);
    };
    heard(1);
    current.heard.get('campaign_members')?.();
    await saver.refresh();
    await stored(1);
    // Was on its way when the role changed
    heard(2);
    vi.advanceTimersByTime(3000);
    await stored(2);
    heard(3);
    window.dispatchEvent(new Event('pagehide'));
    await stored(3);
    saver.close();
    vi.useRealTimers();
  });
});
