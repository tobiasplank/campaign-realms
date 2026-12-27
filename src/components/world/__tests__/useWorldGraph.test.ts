/** The world register shows the newest answer, whatever order they arrive in */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { CampaignKeys } from '../../../lib/campaign/keys';
import type { Identity } from '../../../lib/crypto/identity';
import type { WorldGraph } from '../../../lib/world';
import { fakePage } from '../../play/__tests__/fakeReact';

const page = vi.hoisted(() => ({ current: null as ReturnType<typeof fakePage> | null, requests: [] as { answer: (graph: unknown) => void; fail: () => void }[] }));
vi.mock('react', async () => {
  const { fakePage } = await import('../../play/__tests__/fakeReact');
  page.current = fakePage();
  return page.current.hooks;
});
vi.mock('../../../lib/realtime/useRealtime', () => ({ useRealtime: () => undefined }));
vi.mock('../../../lib/world', () => ({
  loadWorldGraph: () => new Promise((resolve, reject) => page.requests.push({ answer: resolve, fail: () => reject(new Error('offline')) })),
}));
import { useWorldGraph } from '../useWorldGraph';

const [keys, identity] = [{} as CampaignKeys, {} as Identity];
let world: ReturnType<typeof useWorldGraph>;
const render = () => page.current!.render(() => void (world = useWorldGraph('c', keys, identity, 'en')));
const graph = (name: string) => ({ name }) as unknown as WorldGraph;

beforeEach(() => {
  vi.useFakeTimers();
  page.requests = [];
  render();
});
afterEach(() => {
  page.current!.reset();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it('keeps the newer answer when an older one arrives after it', async () => {
  const saved = world.reload();
  page.requests[1].answer(graph('new'));
  await saved;
  page.requests[0].answer(graph('old'));
  await vi.advanceTimersByTimeAsync(0);
  render();
  expect(world.graph).toEqual(graph('new'));
});

it('shows the older answer while the newer one is on its way', async () => {
  void world.reload();
  page.requests[0].answer(graph('old'));
  await vi.advanceTimersByTimeAsync(0);
  render();
  expect(world.graph).toEqual(graph('old'));
});

it('tries a failed load once more before whoever waits goes on', async () => {
  const failed = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  page.requests[0].fail();
  await vi.advanceTimersByTimeAsync(1000);
  page.requests[1].answer(graph('new'));
  await vi.advanceTimersByTimeAsync(0);
  render();
  expect([world.graph, failed.mock.calls.length]).toEqual([graph('new'), 0]);
  const again = world.reload();
  page.requests[2].fail();
  await vi.advanceTimersByTimeAsync(1000);
  page.requests[3].fail();
  await again;
  expect([page.requests.length, failed.mock.calls.length]).toEqual([4, 1]);
});
