/** A read that failed is made up for by the page itself (loadAgain.ts) */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const say = vi.hoisted(() => ({ answer: 200 as number | 'offline' | 'torn', ms: 0 }));
vi.mock('../request', () => ({
  apiFetch: async () => {
    if (say.ms) await new Promise((resolve) => setTimeout(resolve, say.ms));
    if (say.answer === 'offline') throw new TypeError('offline');
    return new Response(say.answer === 'torn' ? '{"a' : '{}', { status: say.answer === 'torn' ? 200 : say.answer });
  },
}));

type Modules = typeof import('../loadAgain') & typeof import('../client') & typeof import('../wire');
let page: Modules;
let heard: boolean[];
const round = vi.fn();
const read = (init?: RequestInit) => page.fetchWire('/api/x', init, () => 'ok', (status) => new Error(String(status))).catch(() => 'failed');

beforeEach(async () => {
  vi.useFakeTimers();
  vi.spyOn(Math, 'random').mockReturnValue(1);
  vi.stubGlobal('window', new EventTarget());
  vi.resetModules();
  page = { ...(await import('../loadAgain')), ...(await import('../client')), ...(await import('../wire')) };
  heard = [];
  window.addEventListener(page.STALE_EVENT, (event) => heard.push((event as CustomEvent<{ stale: boolean }>).detail.stale));
  Object.assign(say, { answer: 200, ms: 0 });
  round.mockReset().mockImplementation(() => void read());
  page.onLoadAgain(round);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('a read that failed', () => {
  it('needs no message of the view only while the page makes up for it', async () => {
    const quiet = async (answer: typeof say.answer, init?: RequestInit) => {
      say.answer = answer;
      const parse = () => {
        if (answer === 'torn') throw new page.WireError('x');
        return 'ok';
      };
      return page.fetchWire('/api/x', init, parse, (status) => new Error(String(status))).then(
        () => null,
        (err: unknown) => page.isMadeUpFor(err),
      );
    };
    for (const answer of ['offline', 'torn', 500, 503] as const) expect([answer, await quiet(answer)]).toEqual([answer, true]);
    // A clear answer, and a write, are for the view to say
    for (const answer of [400, 403, 404] as const) expect([answer, await quiet(answer)]).toEqual([answer, false]);
    expect(await quiet(500, { method: 'POST' })).toBe(false);
  });

  it.each(['offline', 'torn', 500, 503, 408, 429] as const)('is made up for once after %s, without a word', async (answer) => {
    say.answer = answer;
    await read();
    say.answer = 200;
    await vi.advanceTimersByTimeAsync(4_900);
    expect(round).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(600_000);
    expect([round.mock.calls.length, heard]).toEqual([1, []]);
  });

  it('is left alone when the answer was clear, the page gave up, or it was a write', async () => {
    for (const status of [400, 401, 403, 404, 409]) {
      say.answer = status;
      await read();
    }
    say.answer = 'offline';
    await read({ signal: AbortSignal.abort() });
    await read({ method: 'POST', body: '{}' });
    await vi.advanceTimersByTimeAsync(600_000);
    expect(round).not.toHaveBeenCalled();
  });

  it('is asked for less and less often, and the page says so after a while until all is well', async () => {
    say.answer = 503;
    await Promise.all([read(), read(), read()]);
    await vi.advanceTimersByTimeAsync(29_000);
    expect([round.mock.calls.length, heard]).toEqual([2, []]);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(heard).toEqual([true]);
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(round.mock.calls.length).toBeLessThan(20);
    say.answer = 200;
    await vi.advanceTimersByTimeAsync(330_000);
    expect(heard).toEqual([true, false]);
    // From the start again
    round.mockClear();
    say.answer = 503;
    await read();
    await vi.advanceTimersByTimeAsync(5_100);
    expect(round).toHaveBeenCalledTimes(1);
  });
});

describe('answers that take long', () => {
  it.each([7_000, 12_000, 14_000, 60_000])('do not pass for a round that went through: failures after %d ms', async (ms) => {
    Object.assign(say, { answer: 503, ms });
    void read();
    await vi.advanceTimersByTimeAsync(1_800_000);
    expect(round.mock.calls.length).toBeLessThan(16);
    expect(heard).toEqual([true]);
    say.answer = 200;
    await vi.advanceTimersByTimeAsync(500_000);
    expect(heard).toEqual([true, false]);
  });

  it('do not keep a round open for ever when they never come', async () => {
    say.answer = 503;
    await read();
    Object.assign(say, { answer: 200, ms: 1e9 });
    await vi.advanceTimersByTimeAsync(1_800_000);
    expect(round.mock.calls.length).toBeGreaterThan(4);
    expect(round.mock.calls.length).toBeLessThan(16);
    expect(heard).toEqual([true]);
    say.ms = 0;
    await vi.advanceTimersByTimeAsync(500_000);
    expect(heard).toEqual([true, false]);
  });
});

describe('a stream that stays away', () => {
  it('is named after a while, also while reads go through', async () => {
    page.markOld('stream:c');
    await vi.advanceTimersByTimeAsync(20_000);
    page.markFresh('stream:c');
    await vi.advanceTimersByTimeAsync(60_000);
    expect(heard).toEqual([]);
    page.markOld('stream:c');
    page.markOld('stream:c');
    say.answer = 503;
    await read();
    say.answer = 200;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(heard).toEqual([true]);
    page.markFresh('stream:c');
    expect(heard).toEqual([true, false]);
  });
});
