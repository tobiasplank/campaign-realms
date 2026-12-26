/** Following maps in the background (plan 09): what is told, how often, and trying again */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CampaignKeys } from '../../../../lib/campaign/keys';
import type { Identity } from '../../../../lib/crypto/identity';
import type { MapProblem } from '../../../../lib/maps/marksStore';

const work = vi.hoisted(() => ({ answers: [] as (unknown[] | Error)[], runs: 0, toasts: [] as string[], actions: [] as (() => void)[], dismissed: [] as string[], removed: [] as string[], tidied: 0 }));
vi.mock('../../../../lib/maps/drawing/leftovers', () => ({ tidyDrawnMaps: () => Promise.resolve(void (work.tidied += 1)) }));
vi.mock('../../../../lib/maps/marksStore', () => ({
  reconcileMapMarks: () => {
    work.runs += 1;
    const answer = work.answers.shift() ?? [];
    return answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer);
  },
  removeHiddenMarks: (_: string, id: string) => Promise.resolve(void work.removed.push(id)),
}));
vi.mock('../../../../lib/ui/toast', () => ({
  showToast: (message: string) => void work.toasts.push(message),
  dismissToast: (topic: string) => void work.dismissed.push(topic),
  showLastingToast: (message: string, action: { run: () => void } | null) => {
    work.toasts.push(message);
    if (action) work.actions.push(action.run);
  },
}));
vi.mock('../../../../lib/world', () => ({ loadWorldNodes: () => Promise.resolve([{ id: 'mill', payload: { title: 'Old mill' } }, { id: 'inn', payload: { title: 'Red inn' } }]) }));

const { mapFollower } = await import('../mapFollower');
const { dropAllShared } = await import('../../../../lib/api/shared');
const place = (id: string) => ({ id, kind: 'place' as const, name: null });
const problem = (change: Partial<MapProblem> = {}): MapProblem => ({ id: 'm', title: 'Valley', savedAt: '2026-12-24T12:00:00Z', secretLocked: false, seen: [place('mill')], waiting: [], retry: false, ...change });
const run = async (follower = mapFollower('c')) => {
  await follower.run({} as CampaignKeys, {} as Identity);
  return follower;
};

beforeEach(() => {
  const stored = new Map<string, string>();
  vi.stubGlobal('window', { sessionStorage: { getItem: (key: string) => stored.get(key) ?? null, setItem: (key: string, value: string) => stored.set(key, value), removeItem: (key: string) => stored.delete(key) } });
  vi.useFakeTimers();
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  Object.assign(work, { answers: [], runs: 0, toasts: [], actions: [], dismissed: [], removed: [], tidied: 0 });
  return () => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  };
});

describe('mapFollower', () => {
  it('tells of every further place, but of none twice', async () => {
    work.answers = [[problem()], [problem()], [problem({ seen: [place('mill'), place('inn')] })], [], [problem()]];
    const follower = await run();
    expect(work.toasts).toHaveLength(1);
    expect(work.toasts[0]).toContain('Old mill');
    await run(follower);
    expect(work.toasts).toHaveLength(1);
    await run(follower);
    expect(work.toasts[1]).toContain('Red inn');
    // Fine in between: the notice goes away; then again
    await run(follower);
    expect(work.dismissed).toEqual(['map:m:seen']);
    await run(follower);
    expect(work.toasts).toHaveLength(3);
  });

  it('offers to take the places off the map', async () => {
    work.answers = [[problem()]];
    await run();
    work.actions[0]();
    await vi.advanceTimersByTimeAsync(0);
    expect(work.removed).toEqual(['m']);
    expect(work.toasts).toHaveLength(2);
  });

  it('tells of a full map and of a hidden part that stays closed', async () => {
    work.answers = [[problem({ seen: [], waiting: [place('inn')] }), problem({ id: 'n', seen: [], secretLocked: true }), problem({ id: 's', title: null, seen: [], secretLocked: true })]];
    await run();
    expect(work.toasts).toHaveLength(3);
    expect(work.toasts[0]).toContain('Red inn');
    expect(work.toasts[2]).toContain('December 24, 2026');
    expect(work.actions).toEqual([]);
  });

  it('tries again by itself, tells only when that fails too, and stops once it worked', async () => {
    work.answers = [[problem({ retry: true })], [problem({ retry: true })], []];
    await run();
    expect(work.toasts).toEqual([]);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(work.toasts).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(20_000);
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(work.runs).toBe(3);
  });

  it('looks for files that stayed behind once in ten minutes, after everything else went well', async () => {
    work.answers = [[problem({ retry: true })]];
    const follower = await run();
    expect(work.tidied).toBe(0);
    await vi.advanceTimersByTimeAsync(5_000);
    await run(follower);
    expect(work.tidied).toBe(1);
    await vi.advanceTimersByTimeAsync(600_001);
    await run(follower);
    expect(work.tidied).toBe(2);
  });

  it('tries again when loading failed, and never after the vault was locked', async () => {
    work.answers = [new TypeError('line'), new TypeError('line')];
    await run();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(work.runs).toBe(2);
    dropAllShared();
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(work.runs).toBe(2);
  });
});
