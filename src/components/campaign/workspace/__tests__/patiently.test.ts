/** Background work that follows signals: one run at a time, trying again, and stopping (plan 09) */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CampaignKeys } from '../../../../lib/campaign/keys';
import type { Identity } from '../../../../lib/crypto/identity';
import { dropAllShared } from '../../../../lib/api/shared';
import { patiently, sinceUnlocked } from '../patiently';

const me = {} as Identity;
const keysOf = (campaignId: string) => ({ campaignId }) as CampaignKeys;
const HOUR = 3_600_000;

/** Work whose runs end when the test says so */
function byHand() {
  const runs: { campaignId: string; tries: number; end: (again: boolean) => Promise<void> }[] = [];
  const follower = patiently(
    ({ campaignId }, _, tries) =>
      new Promise((resolve) => {
        runs.push({
          campaignId,
          tries,
          end: async (again) => {
            resolve(again);
            await vi.advanceTimersByTimeAsync(0);
          },
        });
      }),
  );
  return { runs, follower };
}

beforeEach(() => {
  vi.useFakeTimers();
  return () => void vi.useRealTimers();
});

describe('patiently', () => {
  it('runs once more with the newest keys when it is asked during a run, never twice at once', async () => {
    const { runs, follower } = byHand();
    let settled = false;
    void follower.run(keysOf('a'), me);
    void follower.run(keysOf('b'), me);
    void follower.run(keysOf('c'), me).then(() => (settled = true));
    expect(runs).toHaveLength(1);
    await runs[0].end(false);
    expect(runs.map(({ campaignId }) => campaignId)).toEqual(['a', 'c']);
    expect(settled).toBe(false);
    await runs[1].end(false);
    expect(settled).toBe(true);
    await vi.advanceTimersByTimeAsync(HOUR);
    expect(runs).toHaveLength(2);
    // And again after that
    void follower.run(keysOf('d'), me);
    expect(runs).toHaveLength(3);
  });

  it('waits longer from try to try, and starts over once it worked', async () => {
    const { runs, follower } = byHand();
    void follower.run(keysOf('a'), me);
    await runs[0].end(true);
    await vi.advanceTimersByTimeAsync(4_999);
    expect(runs).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    await runs[1].end(true);
    await vi.advanceTimersByTimeAsync(19_999);
    expect(runs).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(1);
    await runs[2].end(false);
    void follower.run(keysOf('a'), me);
    expect(runs.map(({ tries }) => tries)).toEqual([0, 1, 2, 0]);
  });

  it('tells a longer run that the vault was locked meanwhile', () => {
    const before = sinceUnlocked();
    expect(before()).toBe(true);
    dropAllShared();
    expect([before(), sinceUnlocked()()]).toEqual([false, true]);
  });

  it('starts nothing any more when it was stopped or the vault locked during a run', async () => {
    for (const stop of ['stop', 'lock']) {
      const { runs, follower } = byHand();
      void follower.run(keysOf('a'), me);
      void follower.run(keysOf('b'), me);
      if (stop === 'stop') follower.stop();
      else dropAllShared();
      await runs[0].end(true);
      await vi.advanceTimersByTimeAsync(HOUR);
      expect(runs, stop).toHaveLength(1);
      void follower.run(keysOf('c'), me);
      expect(runs, stop).toHaveLength(2);
    }
  });
});
