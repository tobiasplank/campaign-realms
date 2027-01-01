/**
 * Two windows with the same drawing: the real hook with a stand-in for React,
 * the relay and the browser's stream. Packets are only written as base64;
 * `live.test.ts` tests the sealing.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { fakePage } from '../../../play/__tests__/fakeReact';
import { openDrawing, type DrawingSaver } from '../../../../lib/maps/drawing/saving';
import { partsOf, setPart } from '../../../../lib/maps/drawing/merge';
import { barrel, idOf } from '../../../../lib/maps/drawing/__tests__/examples';
import { server } from '../../../../lib/maps/drawing/__tests__/pieceServer';
import { turn } from '../../../../lib/crypto/__tests__/packingInStep';
import type { MapAccess } from '../../OpenMapPage';
import type { TogetherInHand } from '../useTogether';

const DRAWING = '01a240e4-26d7-79b3-b850-bfdd13a7bc1e';
const USER = '01a240e4-26d7-79b3-b850-bfdd13a7bc1f';

const current = vi.hoisted(() => ({ page: null as { hooks: Record<string, (...args: never[]) => unknown> } | null }));
vi.mock('react', async (original) => {
  const real = await original<Record<string, unknown>>();
  const names = ['useCallback', 'useRef', 'useState', 'useEffect'];
  return { ...real, ...Object.fromEntries(names.map((name) => [name, (...args: never[]) => current.page!.hooks[name](...args)])) };
});
vi.mock('../../../../lib/crypto/packing', () => import('../../../../lib/crypto/__tests__/packingInStep'));
vi.mock('../../../../lib/api/request', () => ({
  apiFetch: async (_url: string, init: { body: string }) => {
    for (const stream of streams) if (stream.readyState === 1) stream.tell('live', JSON.stringify({ ...JSON.parse(init.body), from: USER }));
    return new Response('{}');
  },
}));
vi.mock('../../../../lib/maps/drawing/live', () => ({
  mapLive: {
    deriveKey: async () => ({}),
    seal: async (_key: unknown, entry: string, type: string, session: string, v: number, bytes: Uint8Array) => ({ entry, type, session, v, iv: 'AAAA', data: Buffer.from(bytes).toString('base64') || 'AAA=' }),
    open: async (_key: unknown, packet: { data: string }) => new Uint8Array(Buffer.from(packet.data, 'base64')),
  },
}));

class FakeStream extends EventTarget {
  static readonly CLOSED = 2;
  readyState = 0;
  constructor() {
    super();
    streams.push(this);
    setTimeout(() => {
      if (this.readyState !== 0) return;
      this.readyState = 1;
      this.tell('ready', '{}');
    }, 1);
  }
  tell(event: string, data: string) {
    this.dispatchEvent(new MessageEvent(event, { data }));
  }
  close() {
    this.readyState = 2;
  }
}
const streams: FakeStream[] = [];

const { useTogether } = await import('../useTogether');
const access = { campaignId: '01a240e4-26d7-79b3-b850-bfdd13a7bc1d', keys: { keys: { dm: { key: new Uint8Array(32).fill(7), version: 1 } } } } as unknown as MapAccess;

const closing: (() => void)[] = [];
async function openWindow(store: Parameters<typeof openDrawing>[0], letter: string) {
  const own = new EventTarget();
  vi.stubGlobal('window', own);
  const saver: DrawingSaver = await openDrawing(store);
  const page = fakePage();
  const onLost = () => undefined;
  const draw = () => {
    let live: TogetherInHand | null = null;
    current.page = page as never;
    page.render(() => void (live = useTogether(access, DRAWING, saver, false, onLost)));
    return live! as TogetherInHand;
  };
  draw();
  closing.push(() => (page.reset(), saver.close()));
  return {
    saver,
    get live() {
      return draw();
    },
    put: (number: number) => {
      saver.change([setPart(saver.current().drawing, barrel(number), letter.repeat(16))]);
      draw().changed([idOf(number)]);
    },
    parts: () => partsOf(saver.current().drawing).map(({ id }) => id).sort(),
    /** Works on the page: it is seen and has the focus */
    look: () => (document.dispatchEvent(new Event('visibilitychange')), own.dispatchEvent(new Event('focus'))),
    leave: () => own.dispatchEvent(new Event('pagehide')),
    back: (persisted = true) => own.dispatchEvent(Object.assign(new Event('pageshow'), { persisted })),
  };
}

/** Small steps, so what one window sends reaches the other in between */
async function pass(ms: number) {
  for (let gone = 0; gone < ms; gone += 20) {
    await vi.advanceTimersByTimeAsync(20);
    await turn();
  }
}

/** At most some seconds on the clock of the test */
async function until<T>(read: () => T, wanted: T) {
  for (let tries = 0; tries < 200 && JSON.stringify(read()) !== JSON.stringify(wanted); tries += 1) await pass(20);
  expect(read()).toEqual(wanted);
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  vi.stubGlobal('document', Object.assign(new EventTarget(), { visibilityState: 'visible' }));
  vi.stubGlobal('EventSource', FakeStream);
});
afterEach(() => {
  closing.splice(0).forEach((close) => close());
  streams.length = 0;
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('gives its stream back when the page is left, and loses nothing until somebody goes back to it', async () => {
  const { store } = server();
  const [ada, ben] = [await openWindow(store, 'a'), await openWindow(store, 'b')];
  await pass(1000);
  ada.live.hold(idOf(9));
  ben.live.hold(idOf(8));
  const held = () => [ada, ben].map(({ live }) => live.peers.map(({ holds }) => holds));
  await until(held, [[idOf(8)], [idOf(9)]]);

  ben.leave();
  expect(streams.map(({ readyState }) => readyState)).toEqual([1, FakeStream.CLOSED]);
  await until(() => ada.live.peers.length, 0);
  // Drawn in the last moment, and by the other one meanwhile
  ben.put(1);
  ada.put(2);
  await pass(1000);
  expect([streams.length, ben.parts(), ada.parts(), ben.live.broken]).toEqual([2, [idOf(1)], [idOf(2)], false]);

  ben.back();
  await until(() => [ada.parts(), ben.parts()], [[idOf(1), idOf(2)], [idOf(1), idOf(2)]]);
  await until(held, [[idOf(8)], [idOf(9)]]);
  expect(streams.map(({ readyState }) => readyState)).toEqual([1, FakeStream.CLOSED, 1]);
});

it('opens one stream when a page that had made room for a newer one comes back', async () => {
  const { store } = server();
  const ada = await openWindow(store, 'a');
  await pass(100);
  streams[0].tell('replaced', '{}');
  ada.leave();
  await pass(20_000);
  // Browsers show the page before they say that it came back
  ada.look();
  expect(streams).toHaveLength(1);
  ada.back();
  await pass(100);
  ada.look();
  expect(streams.map(({ readyState }) => readyState)).toEqual([FakeStream.CLOSED, 1]);
});

it('opens no second stream on a page that was loaded anew, and none after it was closed', async () => {
  const { store } = server();
  const ada = await openWindow(store, 'a');
  await pass(100);
  ada.back(false);
  expect(streams).toHaveLength(1);
  closing.splice(0).forEach((close) => close());
  ada.leave();
  ada.back();
  await pass(100);
  expect(streams.map(({ readyState }) => readyState)).toEqual([FakeStream.CLOSED]);
});
