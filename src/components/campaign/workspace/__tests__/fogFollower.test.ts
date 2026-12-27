/** Following maps with fog: a request that failed is tried again soon, not at the next signal */
import { beforeEach, expect, it, vi } from 'vitest';
import type { CampaignKeys } from '../../../../lib/campaign/keys';
import type { Identity } from '../../../../lib/crypto/identity';
import { FogRequestError } from '../../../../lib/maps/fog/client';
import { MapUploadError } from '../../../../lib/maps/upload';
import { patiently } from '../patiently';

const work = vi.hoisted(() => ({ failures: [] as Error[], runs: 0 }));
vi.mock('../../../../lib/maps/fog/refresh', () => ({
  newMemory: () => ({}),
  refreshViews: () => {
    work.runs += 1;
    const failure = work.failures.shift();
    return failure ? Promise.reject(failure) : Promise.resolve();
  },
}));
vi.mock('../../../../lib/maps/fog/store', async (original) => ({ ...(await original<object>()), reconcileViewAudiences: () => Promise.resolve() }));
const { followFog } = await import('../fogFollower');

beforeEach(() => {
  work.runs = 0;
  vi.useFakeTimers();
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  return () => void vi.useRealTimers();
});

it.each([
  ['after five seconds when the fogs of several maps could not be loaded', new FogRequestError(500, ''), 2],
  ['not when only room for pictures is missing', new AggregateError([new MapUploadError('full')]), 1],
])('tries again %s', async (_, failure, runs) => {
  work.failures = [failure];
  await patiently((keys, identity) => followFog('c', keys, identity)).run({} as CampaignKeys, {} as Identity);
  expect(work.runs).toBe(1);
  await vi.advanceTimersByTimeAsync(5_000);
  expect(work.runs).toBe(runs);
  await vi.advanceTimersByTimeAsync(3_600_000);
  expect(work.runs).toBe(runs);
});
