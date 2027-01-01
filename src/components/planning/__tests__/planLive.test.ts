/**
 * Two windows with the same planning entry over a relay that loses packets:
 * the real hook with a stand-in for React, the relay and the browser's
 * stream. Packets are only written as base64: sealing takes real time, and
 * `live.test.ts` tests it.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { parsePresence, reaches, stateOf } from '../../../lib/planning/livePresence';
import type { CampaignKeys } from '../../../lib/campaign/keys';
import { fakePage } from '../../play/__tests__/fakeReact';
import type { PlanLive } from '../usePlanLive';

const CAMPAIGN = '01a240e4-26d7-79b3-b850-bfdd13a7bc1d';
const ENTRY = '01a240e4-26d7-79b3-b850-bfdd13a7bc1e';
const USER = '01a240e4-26d7-79b3-b850-bfdd13a7bc1f';

type Page = ReturnType<typeof fakePage>;
const current = vi.hoisted(() => ({ page: null as { hooks: Record<string, (...args: never[]) => unknown> } | null }));
vi.mock('react', async (original) => {
  const real = await original<Record<string, unknown>>();
  const names = ['useMemo', 'useCallback', 'useRef', 'useState', 'useEffect'];
  return { ...real, ...Object.fromEntries(names.map((name) => [name, (...args: never[]) => current.page!.hooks[name](...args)])) };
});
vi.mock('../../../lib/api/request', () => ({
  apiFetch: async (_url: string, init: { body: string }) => {
    const status = relay.answer(JSON.parse(init.body) as { type: string });
    if (status === null) throw new TypeError('Failed to fetch');
    if (status === 200) for (const stream of streams) if (stream.readyState === 1) stream.tell('live', JSON.stringify({ ...JSON.parse(init.body), from: USER }));
    return new Response('{}', { status });
  },
}));

vi.mock('../../../lib/planning/live', () => ({
  planLive: {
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
    setTimeout(() => this.open(), 0);
  }
  open() {
    this.readyState = 1;
    this.tell('ready', '{}');
  }
  tell(event: string, data: string) {
    this.dispatchEvent(new MessageEvent(event, { data }));
  }
  close() {
    this.readyState = 2;
  }
  /** The connection broke; the browser opens it again by itself unless it is over */
  breaks(over = false) {
    this.readyState = over ? 2 : 0;
    this.dispatchEvent(new Event('error'));
  }
}
const streams: FakeStream[] = [];
/** What the way to the relay does with a packet; null when it never got there */
const relay = { answer: (_packet: { type: string }): number | null => 200 };

const { usePlanLive } = await import('../usePlanLive');
const keysOf = (version: number) => ({ keys: { dm: { key: new Uint8Array(32).fill(7), version } } }) as unknown as CampaignKeys;

const pages: Page[] = [];
function openWindow(revision = 1) {
  let keys = keysOf(1);
  const page = fakePage();
  pages.push(page);
  const view = { live: null as PlanLive | null };
  const draw = () => {
    current.page = page as never;
    page.render(() => void (view.live = usePlanLive({ campaignId: CAMPAIGN, entryId: ENTRY, revision, keys, user: { name: 'DM', slot: 1 } })));
  };
  draw();
  const text = () => view.live!.doc.getText('t');
  return {
    get live() {
      draw();
      return view.live!;
    },
    /** The key was replaced */
    rekey: (version: number) => {
      keys = keysOf(version);
      draw();
    },
    type: (value: string) => text().insert(text().length, value),
    read: () => text().toString(),
  };
}

/** Small steps, so what one window sends reaches the other in between */
async function pass(ms: number) {
  for (let gone = 0; gone < ms; gone += 20) {
    await vi.advanceTimersByTimeAsync(20);
    await new Promise((resolve) => setImmediate(resolve));
  }
}
type View = ReturnType<typeof openWindow>;
const settle = (view: View) => during(view.live.session.settle());
const hears = (view: View, revision: number) => during(view.live.session.hears(revision));
const saved = (view: View, revision: number) => during(view.live.session.saved(revision).then(() => true));
/** Lets time pass until the page has its answer */
async function during<T>(work: Promise<T>) {
  let result: T | null = null;
  void work.then((value) => (result = value));
  for (let tries = 0; result === null && tries < 400; tries++) await pass(20);
  return result;
}
async function two() {
  const a = openWindow();
  await pass(1000);
  const b = openWindow();
  await pass(1000);
  a.type('Start');
  await pass(500);
  expect(b.read()).toBe('Start');
  return { a, b, streamA: streams[0], streamB: streams[1] };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
  const target = new EventTarget();
  vi.stubGlobal('window', Object.assign(target, { setTimeout, clearTimeout, setInterval, clearInterval }));
  vi.stubGlobal('document', Object.assign(new EventTarget(), { visibilityState: 'visible' }));
  vi.stubGlobal('EventSource', FakeStream);
  relay.answer = () => 200;
});
afterEach(() => {
  pages.splice(0).forEach((page) => page.reset());
  streams.length = 0;
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('an entry edited in two windows', () => {
  it.each([['the rate limit', 429], ['a gap in the network', null]])('catches up after %s swallowed a change', async (_, answer) => {
    const { a, b } = await two();
    relay.answer = () => answer;
    a.type(' lost');
    await pass(500);
    relay.answer = () => 200;
    a.type(' later');
    await pass(3000);
    expect(b.read()).toBe('Start lost later');
    expect(await settle(a)).toBe('ready');
    expect(await settle(b)).toBe('ready');
  });

  it('does not let a form save while the others lack its changes', async () => {
    const { a } = await two();
    relay.answer = () => 429;
    a.type(' lost');
    expect(await settle(a)).toBe('waiting');
    relay.answer = () => 200;
    expect(await settle(a)).toBe('ready');
  });

  it('lets a form save alone when the relay is down or nobody else is there', async () => {
    const { a } = await two();
    relay.answer = () => 503;
    a.type(' lost');
    expect(await settle(a)).toBe('ready');
    expect(a.live.status).toBe('offline');
    relay.answer = () => 200;
    await pass(5000);
    expect(a.live.status).toBe('live');

    pages.splice(0).forEach((page) => page.reset());
    const only = openWindow();
    await pass(1000);
    relay.answer = () => 429;
    only.type('x');
    expect(await settle(only)).toBe('ready');
  });

  it('asks again when it notices a gap, also with a window that never repeats', async () => {
    const { a, b, streamB } = await two();
    // Swallowed on the way to B only: A believes it arrived
    const tell = streamB.tell.bind(streamB);
    streamB.tell = () => undefined;
    a.type(' lost');
    await pass(300);
    streamB.tell = tell;
    a.type(' later');
    await pass(4000);
    expect(b.read()).toBe('Start lost later');
    expect(await settle(b)).toBe('ready');
  });

  it('takes the document over from the others after its stream broke', async () => {
    const { a, b, streamB } = await two();
    streamB.breaks();
    a.type(' A');
    b.type(' B');
    await pass(500);
    streamB.open();
    await pass(500);
    expect(b.read()).toContain(' A');
    expect(b.read()).toBe(a.read());
    expect(await settle(b)).toBe('ready');
  });

  it('gives its stream back when the page is left, and loses nothing until somebody goes back to it', async () => {
    const shared = window;
    const ofB = Object.assign(new EventTarget(), { setTimeout, clearTimeout, setInterval, clearInterval });
    const a = openWindow();
    await pass(1000);
    vi.stubGlobal('window', ofB);
    const b = openWindow();
    await pass(1000);
    vi.stubGlobal('window', shared);
    b.live.awareness.setLocalStateField('user', { name: 'B', slot: 2 });
    await pass(1000);
    const seenByA = () => [...a.live.awareness.getStates().values()].map((state) => (state.user as { name: string } | undefined)?.name).sort();
    expect([seenByA(), a.live.peers.length]).toEqual([['B', 'DM'], 1]);

    // Typed in the last moment, and the way out is blocked
    b.type('from B');
    relay.answer = () => null;
    ofB.dispatchEvent(new Event('pagehide'));
    expect(streams[1].readyState).toBe(FakeStream.CLOSED);
    await pass(100);
    relay.answer = () => 200;
    a.type(' from A');
    await pass(1000);
    expect(streams).toHaveLength(2);

    ofB.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }));
    await pass(4000);
    expect(streams).toHaveLength(3);
    expect(b.read()).toBe(a.read());
    expect(a.read()).toContain('from B');
    expect(a.read()).toContain('from A');
    expect([seenByA(), a.live.peers.length, b.live.status]).toEqual([['B', 'DM'], 1, 'live']);
    expect(await settle(b)).toBe('ready');
  });

  it('says goodbye when the page is left', async () => {
    const { a, streamB } = await two();
    expect(a.live.peers).toHaveLength(1);
    streamB.close();
    const told: string[] = [];
    relay.answer = ({ type }) => (told.push(type), 200);
    window.dispatchEvent(new Event('pagehide'));
    await pass(500);
    expect(told.filter((type) => type === 'bye')).toHaveLength(2);
  });

  it('opens one stream when a page that had lost its own comes back', async () => {
    const { a, streamA } = await two();
    streamA.tell('replaced', '{}');
    window.dispatchEvent(new Event('pagehide'));
    await pass(20_000);
    const before = streams.length;
    // Browsers show the page before they say that it came back
    document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new Event('focus'));
    expect(streams).toHaveLength(before);
    window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }));
    await pass(4000);
    // One for each of the two windows
    expect(streams).toHaveLength(before + 2);
    expect(a.live.status).toBe('live');
  });

  it('stays away once a newer window took its place, until somebody works on it', async () => {
    const { a, b, streamA } = await two();
    streamA.tell('replaced', '{}');
    expect(a.live.status).toBe('offline');
    await pass(60_000);
    expect(streams).toHaveLength(2);
    b.type(' B');
    await pass(500);
    expect(await settle(a)).toBe('ready');
    a.type(' A');
    await pass(1000);
    expect(streams).toHaveLength(3);
    expect(a.live.status).toBe('live');
    expect(a.read()).toBe(b.read());
    // Taken again at once: typing does not bring it back within a moment
    streams[2].tell('replaced', '{}');
    a.type('!');
    await pass(1000);
    expect(streams).toHaveLength(3);
  });

  it('knows the version another window stored and closed with, also when its own stream breaks afterwards', async () => {
    const { a, b, streamA } = await two();
    b.type(' B');
    expect(await settle(b)).toBe('ready');
    await saved(b, 2);
    pages[1].reset();
    await pass(200);
    streamA.breaks();
    a.type(' A');
    await pass(500);
    streamA.open();
    await pass(200);
    expect(a.live.session.knows()).toBe(2);
    expect(await hears(a, 2)).toBe(true);
  });

  it('does not know a version stored while it was away', async () => {
    const { a, b, streamB } = await two();
    streamB.breaks();
    a.type(' stored by A');
    expect(await settle(a)).toBe('ready');
    await saved(a, 2);
    pages[0].reset();
    await pass(200);
    streamB.open();
    await pass(200);
    expect(b.live.status).toBe('live');
    expect(await hears(b, 2)).toBe(false);
    expect(b.live.session.knows()).toBe(1);
  });

  it('learns a version stored while it was away as soon as somebody answers with the text', async () => {
    const { a, b, streamB } = await two();
    streamB.breaks();
    a.type(' stored by A');
    await pass(200);
    await saved(a, 2);
    expect(b.live.session.knows()).toBe(1);
    streamB.open();
    expect(await hears(b, 2)).toBe(true);
    expect(b.read()).toBe('Start stored by A');
  });

  it('does not know a version whose text did not arrive', async () => {
    const { a, b, streamB } = await two();
    streamB.breaks();
    a.type(' stored by A');
    await pass(200);
    await saved(a, 2);
    relay.answer = (packet) => (packet.type === 'sync' ? 429 : 200);
    streamB.open();
    await pass(1000);
    expect(b.read()).toBe('Start');
    expect(b.live.session.knows()).toBe(1);
    relay.answer = () => 200;
    await pass(5000);
    expect(b.read()).toBe('Start stored by A');
    expect(b.live.session.knows()).toBe(2);
  });

  it.each([
    ['fetches it', true],
    ['does not know the version when nobody has it any more', false],
  ])('notices that the last change before a save got lost on the way and %s', async (_, stays) => {
    const { a, b, streamB } = await two();
    const tell = streamB.tell.bind(streamB);
    streamB.tell = () => undefined;
    a.type(' lost');
    await pass(300);
    expect(await settle(a)).toBe('ready');
    streamB.tell = (event, data) => {
      if ((JSON.parse(data) as { type: string }).type !== 'sync' || stays) tell(event, data);
    };
    await saved(a, 2);
    // Told, but not taken for its own: its text would replace the stored one
    expect([b.read(), b.live.session.knows()]).toEqual(['Start', 1]);
    if (!stays) pages[0].reset();
    await pass(5000);
    expect([b.read(), b.live.session.knows()]).toEqual(stays ? ['Start lost', 2] : ['Start', 1]);
  });

  it.each([
    ['few deletions', 0],
    ['more deletions than it can name', 3_000],
  ])('notices that a deletion before a save got lost on the way, with %s', async (_, more) => {
    const { a, b, streamB } = await two();
    const text = a.live.doc.getText('t');
    text.insert(5, ' secret');
    // Every second letter gone: nothing of it can be told in one
    text.insert(12, 'xy'.repeat(more));
    a.live.doc.transact(() => {
      for (let i = 0; i < more; i++) text.delete(12 + i, 1);
    });
    await pass(500);
    expect(b.read()).toBe(a.read());
    const tell = streamB.tell.bind(streamB);
    streamB.tell = () => undefined;
    text.delete(5, 7);
    await pass(300);
    expect(await settle(a)).toBe('ready');
    streamB.tell = (event, data) => {
      if ((JSON.parse(data) as { type: string }).type !== 'sync') tell(event, data);
    };
    await saved(a, 2);
    // Its next save would bring the sentence back
    expect([b.read().includes('secret'), b.live.session.knows()]).toEqual([true, 1]);
    streamB.tell = tell;
    await pass(5000);
    expect([b.read() === a.read(), b.read().includes('secret'), b.live.session.knows()]).toEqual([true, false, 2]);
    expect(Boolean(parsePresence(a.live.awareness.getLocalState()?.live)?.cut)).toBe(more > 0);
  });

  it('holds a version although it deleted more itself meanwhile', async () => {
    const { a, b, streamA } = await two();
    streamA.tell = () => undefined;
    b.live.doc.getText('t').delete(0, 2);
    await saved(a, 2);
    expect([b.read(), b.live.session.knows()]).toEqual(['art', 2]);
  });

  it('believes a window from before that does not say how far its text went', () => {
    const doc = new Y.Doc();
    const before = { session: 's', seed: 1, saved: 2 };
    expect(parsePresence(before)).toEqual(before);
    const other = new Y.Doc();
    other.getText('t').insert(0, 'x');
    const told = parsePresence({ ...before, ...stateOf(other) })!;
    expect([{}, told, { state: 'AAAA' }, { state: '!' }].map((reach) => reaches(doc, reach))).toEqual([true, false, true, true]);
    Y.applyUpdate(doc, Y.encodeStateAsUpdate(other));
    expect(reaches(doc, told)).toBe(true);
    for (const state of [5, '', '!', 'A'.repeat(9_000)]) expect(parsePresence({ ...before, state })).toEqual(before);
  });

  it('goes on learning after a gap although the other window vanished without a word', async () => {
    const { a, b, streamA, streamB } = await two();
    streamA.close();
    streamB.breaks();
    await pass(100);
    streamB.open();
    await pass(4000);
    // Nobody answered: its own text is the common one, and a third window may join it
    const c = openWindow(1);
    await pass(1000);
    c.type(' C');
    await pass(200);
    await saved(c, 2);
    await pass(200);
    expect(b.read()).toBe('Start C');
    expect(b.live.session.knows()).toBe(2);
    expect(a.live.session.knows()).toBe(1);
  });

  it('takes the version over that the window it joins holds', async () => {
    const { a } = await two();
    await saved(a, 2);
    const c = openWindow(1);
    await pass(1000);
    expect(c.read()).toBe('Start');
    expect(c.live.start).toBe('synced');
    expect(c.live.session.knows()).toBe(2);
  });

  it('sees with a new key only those who have it, too', async () => {
    const { a, b } = await two();
    const former = openWindow();
    await pass(1000);
    const names = (view: View) => [...view.live.awareness.getStates().values()].filter((state) => state.user).length;
    expect([a.live.peers.length, names(a)]).toEqual([2, 3]);
    // The third one lost the role and gets no new key
    a.rekey(2);
    b.rekey(2);
    await pass(3000);
    expect([a.live.peers.length, names(a), b.live.peers.length, names(b)]).toEqual([1, 2, 1, 2]);
    b.type(' again');
    await pass(500);
    expect(a.read()).toBe('Start again');
    expect(former.read()).toBe('Start');
    await saved(b, 2);
    await pass(500);
    expect(a.live.session.knows()).toBe(2);
  });

  it('never mixes its text with one from an older version', async () => {
    const { a, b } = await two();
    const c = openWindow(5);
    await pass(3000);
    expect(c.live.start).toBe('seed');
    c.type('Newer');
    a.type(' older');
    await pass(3000);
    expect(c.read()).toBe('Newer');
    expect(b.read()).toBe('Start older');
    expect(a.read()).toBe('Start older');
    await saved(c, 6);
    expect(await hears(a, 6)).toBe(false);
  });

  it('joins a window that tells a moment later that it holds the version', async () => {
    const { a } = await two();
    const c = openWindow(2);
    await pass(300);
    expect(c.live.start).toBe('pending');
    await saved(a, 2);
    await pass(1000);
    expect(c.live.start).toBe('synced');
    expect(c.read()).toBe('Start');
  });

  it('does not vouch for a version while the others lack its changes', async () => {
    const { a, b } = await two();
    relay.answer = () => 429;
    a.type(' lost');
    await pass(200);
    await saved(a, 2);
    relay.answer = () => 200;
    expect(b.live.session.knows()).toBe(1);
  });

  it('stays below the packets an account may send while somebody types fast', async () => {
    const { a } = await two();
    let sent = 0;
    relay.answer = () => (sent++, 200);
    const started = Date.now();
    while (Date.now() - started < 60_000) {
      a.type('x');
      a.live.awareness.setLocalStateField('cursor', { at: Date.now() });
      await pass(100);
    }
    expect(sent).toBeGreaterThan(200);
    expect(sent).toBeLessThan(900 / 1.5);
  }, 20_000);
});

it('Yjs still keeps a change apart that builds on a missing one', () => {
  const a = new Y.Doc();
  const updates: Uint8Array[] = [];
  a.on('update', (update: Uint8Array) => updates.push(update));
  a.getText('t').insert(0, 'a');
  a.getText('t').insert(1, 'b');
  const b = new Y.Doc();
  Y.applyUpdate(b, updates[1]);
  expect(b.store.pendingStructs).not.toBeNull();
  Y.applyUpdate(b, updates[0]);
  expect(b.store.pendingStructs).toBeNull();
});
