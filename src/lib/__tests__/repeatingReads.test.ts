/** Repeated reads of one page share a limit: nobody waits half a minute to hear that something is wrong */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { repeatingReads, silenceWatch } from '../supabase';

const URL = 'https://realm.example/rest/v1/profiles';
let status = 503;
const ask = vi.fn(async () => {
  if (status === 0) throw new TypeError('unreachable');
  return new Response(null, { status });
});
const read = async (reader: typeof fetch, url = URL, init?: RequestInit) => (await reader(url, init).catch(() => ({ status: 0 }))).status;

beforeEach(() => {
  vi.useFakeTimers({ now: 1_000_000 });
});
afterEach(() => vi.useRealTimers());

it.each([503, 520, 0])('answers %i for eight seconds, then a failure nobody repeats', async (silent) => {
  status = silent;
  const reader = repeatingReads(ask, silenceWatch());
  for (const second of [0, 1, 3, 7]) {
    vi.setSystemTime(1_000_000 + second * 1000);
    expect(await read(reader)).toBe(silent);
  }
  vi.setSystemTime(1_008_000);
  expect(await read(reader)).toBe(500);
});

it('starts anew after an answer, and after a long silence of its own', async () => {
  status = 503;
  const reader = repeatingReads(ask, silenceWatch());
  await read(reader);
  status = 200;
  vi.setSystemTime(1_007_000);
  expect(await read(reader)).toBe(200);
  status = 503;
  vi.setSystemTime(1_009_000);
  expect(await read(reader)).toBe(503);
  vi.setSystemTime(1_100_000);
  expect(await read(reader)).toBe(503);
});

it('shares the limit with the other clients of the server, which a page asks one after the other', async () => {
  status = 503;
  const everyone = silenceWatch();
  const first = repeatingReads(ask, everyone);
  for (const second of [0, 3, 7]) {
    vi.setSystemTime(1_000_000 + second * 1000);
    expect(await read(first)).toBe(503);
  }
  vi.setSystemTime(1_008_000);
  expect(await read(repeatingReads(ask, everyone))).toBe(500);
  status = 200;
  await read(first);
  status = 503;
  expect(await read(repeatingReads(ask, everyone))).toBe(503);
});

it('keeps the limit of a client while others get answers', async () => {
  const everyone = silenceWatch();
  const [failing, fine] = [repeatingReads(ask, everyone), repeatingReads(ask, everyone)];
  for (const second of [0, 4, 7]) {
    vi.setSystemTime(1_000_000 + second * 1000);
    status = 503;
    expect(await read(failing)).toBe(503);
    status = 200;
    await read(fine);
  }
  status = 503;
  vi.setSystemTime(1_008_000);
  expect(await read(failing)).toBe(500);
});

it('leaves writes, the sign-in service and requests that were given up alone', async () => {
  status = 503;
  const reader = repeatingReads(ask, silenceWatch());
  const stopped = AbortSignal.abort();
  for (const second of [0, 4, 9]) {
    vi.setSystemTime(1_000_000 + second * 1000);
    expect(await read(reader, URL, { method: 'POST' })).toBe(503);
    expect(await read(reader, 'https://realm.example/auth/v1/user')).toBe(503);
  }
  status = 0;
  for (const second of [10, 14, 19]) {
    vi.setSystemTime(1_000_000 + second * 1000);
    expect(await read(reader, URL, { signal: stopped })).toBe(0);
  }
});
