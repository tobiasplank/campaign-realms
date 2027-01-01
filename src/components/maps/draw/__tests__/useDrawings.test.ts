/** The list of drawings while the key of the DM roles is on its way (plan 20261224_plan_map_drawing.md, section 5) */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { CampaignKeys } from '../../../../lib/campaign/keys';
import type { Identity } from '../../../../lib/crypto/identity';
import { fakePage } from '../../../play/__tests__/fakeReact';

const current = vi.hoisted(() => ({ page: null as { hooks: Record<string, (...args: never[]) => unknown> } | null, live: true }));
vi.mock('react', async (original) => {
  const real = await original<Record<string, unknown>>();
  const names = ['useCallback', 'useRef', 'useState', 'useEffect'];
  return { ...real, ...Object.fromEntries(names.map((name) => [name, (...args: never[]) => current.page!.hooks[name](...args)])) };
});
vi.mock('../../../../lib/realtime/useRealtime', () => ({ useRealtime: (_: string, __: unknown, ___: unknown, { enabled }: { enabled: boolean }) => void (current.live = enabled) }));

/** Loads that wait for their answer, each with the keys it reads with */
const asked: { keys: CampaignKeys; answer: () => void }[] = [];
vi.mock('../../../../lib/maps/drawing/drawings', () => ({
  loadDrawings: (_: string, keys: CampaignKeys) =>
    new Promise((resolve) => {
      asked.push({ keys, answer: () => resolve(keys.waiting.length ? { drawings: [], locked: [{ id: 'mill', mapId: null }] } : { drawings: [{ id: 'mill', key: 'k', mapId: null }], locked: [] }) });
    }),
  loadDrafts: async () => [],
}));
const { useDrawings } = await import('../useDrawings');

const keysOf = (state: 'there' | 'waiting' | 'lost') => ({ waiting: state === 'there' ? [] : ['dm'], broken: [], held: [], gone: [], lost: state === 'lost' ? ['dm'] : [] }) as unknown as CampaignKeys;
const identity = {} as Identity;
const pass = () => new Promise((resolve) => setTimeout(resolve, 5));

let page = fakePage();
const view = (keys: CampaignKeys, open: string | null = 'mill') => {
  let seen: ReturnType<typeof useDrawings>['drawings'] = null;
  current.page = page as never;
  page.render(() => void (seen = useDrawings('c', keys, identity, { enabled: true, open }).drawings));
  return seen as ReturnType<typeof useDrawings>['drawings'];
};

beforeEach(() => void (page = fakePage()));
afterEach(() => {
  page.reset();
  asked.length = 0;
});

it('opens the drawing of the address once its key is there', async () => {
  const waiting = keysOf('waiting');
  view(waiting);
  await pass();
  asked[0].answer();
  await pass();
  expect(view(waiting)).toMatchObject({ all: [], missing: 'waiting' });
  expect(current.live).toBe(true);

  const there = keysOf('there');
  view(there);
  await pass();
  asked[1].answer();
  await pass();
  expect(view(there)).toMatchObject({ all: [{ id: 'mill' }], locked: [], missing: null });
  // The open drawing lies over the list now
  expect(current.live).toBe(false);
  expect(asked).toHaveLength(2);
});

it('keeps what was read with the key when an older load answers late', async () => {
  view(keysOf('waiting'));
  await pass();
  const there = keysOf('there');
  view(there);
  await pass();
  asked[1].answer();
  await pass();
  asked[0].answer();
  await pass();
  expect(view(there)).toMatchObject({ all: [{ id: 'mill' }], missing: null });
});

it('tells a key that nobody can hand on from one that is on its way', async () => {
  const lost = keysOf('lost');
  view(lost);
  await pass();
  asked[0].answer();
  await pass();
  expect(view(lost)?.missing).toBe('lost');
});
