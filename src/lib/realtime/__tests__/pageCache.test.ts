/** A page that was left holds no stream; back on it everyone loads what was missed */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { NO_MEMBER_HEADER, REVOKED_EVENT } from '../access';

class FakeSource extends EventTarget {
  static readonly CLOSED = 2;
  static all: FakeSource[] = [];
  readyState = 0;
  constructor(readonly url: string) {
    super();
    FakeSource.all.push(this);
  }
  opens() {
    this.readyState = 1;
    this.dispatchEvent(new Event('open'));
  }
  close() {
    this.readyState = 2;
  }
}
let answer: () => Promise<Response>;
vi.mock('../../api/request', () => ({ apiFetch: () => answer() }));

const inUse = () => FakeSource.all.filter(({ readyState }) => readyState !== 2).map(({ url }) => url);
const leave = () => window.dispatchEvent(new Event('pagehide'));
const show = (persisted: boolean) => window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted }));
const listener = () => ({ tables: ['campaigns'] as const, onChange: vi.fn(), onOpen: vi.fn() });

let subscribeRealtime: typeof import('../client').subscribeRealtime;
beforeEach(async () => {
  vi.useFakeTimers();
  vi.stubGlobal('window', Object.assign(new EventTarget(), { setTimeout, clearTimeout }));
  vi.stubGlobal('EventSource', FakeSource);
  FakeSource.all = [];
  answer = async () => new Response(null, { status: 200 });
  vi.resetModules();
  ({ subscribeRealtime } = await import('../client'));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('closes every stream, and opens them again only on a page that was kept', () => {
  const [own, campaign] = [listener(), listener()];
  subscribeRealtime(null, own);
  subscribeRealtime('c', campaign);
  FakeSource.all.forEach((source) => source.opens());
  leave();
  expect(inUse()).toEqual([]);
  show(false);
  expect(inUse()).toEqual([]);
  show(true);
  expect(inUse()).toEqual(['/api/events', '/api/events?campaign=c']);
  // Only once the stream is open: what changes from then on is heard
  expect(campaign.onChange).not.toHaveBeenCalled();
  FakeSource.all.slice(2).forEach((source) => source.opens());
  expect([own.onChange.mock.calls, campaign.onChange.mock.calls]).toEqual([[[null]], [[null]]]);
});

it('loads after coming back also when the stream was not open yet', () => {
  const one = listener();
  subscribeRealtime('c', one);
  leave();
  show(true);
  FakeSource.all[1].opens();
  expect([one.onChange.mock.calls.length, one.onOpen.mock.calls.length]).toEqual([1, 0]);
});

it('opens nothing for who starts to listen on a page that was left, and forgets who stopped', () => {
  const stop = subscribeRealtime('c', listener());
  leave();
  subscribeRealtime(null, listener());
  stop();
  expect(inUse()).toEqual([]);
  show(true);
  expect(inUse()).toEqual(['/api/events']);
});

it('opens one stream when the page asked for one just before it was left', async () => {
  let arrive: (response: Response) => void = () => undefined;
  answer = () => new Promise((resolve) => (arrive = resolve));
  subscribeRealtime('c', listener());
  FakeSource.all[0].readyState = 2;
  FakeSource.all[0].dispatchEvent(new Event('error'));
  await vi.advanceTimersByTimeAsync(5_000);
  leave();
  show(true);
  arrive(new Response(null, { status: 200 }));
  await vi.advanceTimersByTimeAsync(60_000);
  expect(inUse()).toHaveLength(1);
});

it('asks at once after coming back whether the person still belongs, and only then', async () => {
  const revoked = vi.fn();
  window.addEventListener(REVOKED_EVENT, revoked);
  const asked = vi.fn();
  let status = 503;
  answer = async () => (asked(), new Response(null, { status, headers: status === 403 ? { [NO_MEMBER_HEADER]: '1' } : {} }));
  const refuse = () => {
    const source = FakeSource.all[FakeSource.all.length - 1];
    source.readyState = 2;
    source.dispatchEvent(new Event('error'));
  };
  subscribeRealtime('c', listener());
  leave();
  show(true);
  refuse();
  await vi.advanceTimersByTimeAsync(0);
  expect(asked).toHaveBeenCalledTimes(1);
  // A server that restarts is asked less and less often, as ever
  await vi.advanceTimersByTimeAsync(500);
  expect(asked).toHaveBeenCalledTimes(1);

  status = 403;
  leave();
  show(true);
  refuse();
  await vi.advanceTimersByTimeAsync(0);
  expect(asked).toHaveBeenCalledTimes(2);
  expect(revoked).toHaveBeenCalledTimes(1);
});

it('waits before it asks about a stream that opened after coming back and broke later', async () => {
  const asked = vi.fn();
  answer = async () => (asked(), new Response(null, { status: 503 }));
  subscribeRealtime('c', listener());
  leave();
  show(true);
  const source = FakeSource.all[1];
  source.opens();
  source.readyState = 2;
  source.dispatchEvent(new Event('error'));
  await vi.advanceTimersByTimeAsync(500);
  expect(asked).not.toHaveBeenCalled();
});
