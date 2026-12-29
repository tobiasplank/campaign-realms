/**
 * The same sheet in two windows of one browser while another device stores:
 * when the window that stores closes, the other one goes on from where it
 * stood, so nothing counts twice and nothing is lost.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CharacterApiError, type SectionHandle } from '../../../lib/characters/client';
import { catchUp } from '../../../lib/play/rebase';
import { emptyPlayState, parsePlayState, type CharacterPlayState, type PlayLimits } from '../../../lib/play/state';
import { fakeDocument } from './fakeReact';
import { usePlayState, type PlayStateStore } from '../usePlayState';

type Page = ReturnType<(typeof import('./fakeReact'))['fakePage']>;
/** Two pages take turns with the one mocked React */
const react = await vi.hoisted(async () => {
  const { fakePage } = await import('./fakeReact');
  const pages = [fakePage(), fakePage()];
  const now = { page: pages[0] };
  const pass = (name: keyof (typeof now.page)['hooks']) => (...args: unknown[]) => (now.page.hooks[name] as (...args: unknown[]) => unknown)(...args);
  return { pages, now, hooks: { useMemo: pass('useMemo'), useCallback: pass('useCallback'), useRef: pass('useRef'), useState: pass('useState'), useEffect: pass('useEffect') } };
});
vi.mock('react', async (original) => ({ ...(await original<object>()), ...react.hooks }));

/** What each window does when something of the player's characters was stored */
const told = vi.hoisted(() => [] as (() => void)[]);
vi.mock('../../../lib/realtime/useRealtime', () => ({ useRealtime: (_campaign: unknown, _tables: unknown, reload: () => void) => void (told[react.pages.indexOf(react.now.page as Page)] = reload) }));

/** Messages reach the other window at once, or wait here while they are held back */
let late: (() => void)[] | null = null;
class FakeChannel {
  static open = new Set<FakeChannel>();
  onmessage: ((event: { data: unknown }) => void) | null = null;
  constructor() {
    FakeChannel.open.add(this);
  }
  postMessage(data: unknown) {
    for (const other of FakeChannel.open) {
      if (other === this) continue;
      const deliver = () => other.onmessage?.({ data: structuredClone(data) });
      if (late) late.push(deliver);
      else deliver();
    }
  }
  close() {
    FakeChannel.open.delete(this);
  }
}
/** One holder at a time, the next in line follows */
let queue: { start: () => Promise<void>; signal: AbortSignal }[] = [];
let held = false;
const next = () => {
  const turn = held ? undefined : queue.shift();
  if (!turn) return;
  if (turn.signal.aborted) return next();
  held = true;
  void turn.start().then(() => {
    held = false;
    next();
  });
};
const locks = {
  request: (_name: string, { signal }: { signal: AbortSignal }, start: () => Promise<void>) => {
    queue.push({ start, signal });
    void Promise.resolve().then(next);
    return new Promise(() => undefined);
  },
};

const key = new Uint8Array(32);
const limits: PlayLimits = { maxHp: 40, conModifier: 2, slots: [4, 2, 0, 0, 0, 0, 0, 0, 0], pact: null, hitDice: [], uses: [], freeCasts: [] };
let stored: { value: CharacterPlayState; revision: number };
let answerLost = false;
/** Which windows asked for the newest state */
const asked: number[] = [];
const closed = new Set<number>();
const store = (index: number) => async (value: CharacterPlayState, handle: SectionHandle): Promise<SectionHandle> => {
  // A closed window does nothing any more
  if (closed.has(index)) await new Promise(() => undefined);
  if (handle.revision !== stored.revision) throw new CharacterApiError(409, 'changed');
  stored = { value, revision: handle.revision + 1 };
  if (answerLost) await new Promise(() => undefined);
  return { ...handle, revision: stored.revision };
};
const elsewhere = (patch: Partial<CharacterPlayState>) => void (stored = { value: { ...stored.value, ...patch }, revision: stored.revision + 1 });

const stores = [store(0), store(1)];
const views: PlayStateStore[] = [];
const gone = new Set<number>();
let opened: CharacterPlayState;
/** The revision the page loads with */
let revision = 3;
let shown: ReturnType<typeof fakeDocument>;
/** The page of the first window */
let hidden: ReturnType<typeof fakeDocument>;
/** What the windows heard about lost changes */
const lost: (boolean | null)[] = [null, null];
const draw = (index: number) => {
  react.now.page = react.pages[index] as Page;
  react.now.page.render(() => {
    views[index] = usePlayState({
      keyVersion: 1,
      initial: opened,
      handle: revision > 0 ? { key, keyVersion: 1, revision } : null,
      onConflict: (own) => void (lost[index] = own),
      limits,
      enabled: true,
      store: stores[index],
      channel: 'character:bram',
      parse: parsePlayState,
      rebase: async (local) => (asked.push(index), catchUp)(local, { value: stored.value, handle: { key, keyVersion: 1, revision: stored.revision } }),
    });
  });
};
const wait = async (ms: number) => {
  for (let passed = 0; passed < ms; passed += 100) {
    await vi.advanceTimersByTimeAsync(100);
    for (const index of [0, 1]) if (!gone.has(index)) draw(index);
  }
};
/** The view goes, the window stays */
const leave = (index: number) => {
  gone.add(index);
  react.pages[index].reset();
};
/** The browser gives the lock of a closed window to the next one */
const close = (index: number) => {
  closed.add(index);
  leave(index);
  held = false;
  next();
};

beforeEach(async () => {
  vi.useFakeTimers();
  vi.stubGlobal('window', Object.assign(new EventTarget(), { setTimeout, clearTimeout }));
  vi.stubGlobal('BroadcastChannel', FakeChannel);
  vi.stubGlobal('navigator', { locks });
  vi.stubGlobal('document', fakeDocument());
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  queue = [];
  held = false;
  answerLost = false;
  late = null;
  asked.length = 0;
  closed.clear();
  gone.clear();
  FakeChannel.open.clear();
  opened = { ...emptyPlayState(), damage: 10 };
  revision = 3;
  lost.fill(null);
  stored = { value: opened, revision: 3 };
  hidden = fakeDocument();
  vi.stubGlobal('document', hidden);
  draw(0);
  // The second window has a page of its own
  shown = fakeDocument();
  vi.stubGlobal('document', shown);
  await wait(100);
  expect(views.map((view) => view.leader)).toEqual([true, false]);
});
afterEach(() => {
  [0, 1].forEach(close);
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('the second window of a sheet', () => {
  it('stores what is left of a merge once when the first one closes before', async () => {
    elsewhere({ damage: 14 });
    views[0].update({ ...views[0].state, damage: 15 });
    // The first save is refused, the merged one waits for its second
    await wait(1400);
    expect([views[0].state.damage, views[1].state.damage, stored.value.damage]).toEqual([19, 19, 14]);
    close(0);
    await wait(4000);
    expect([views[1].leader, views[1].state.damage, stored.value.damage, views[1].settled]).toEqual([true, 19, 19, true]);
  });

  it('waits for the save of a view that is gone', async () => {
    elsewhere({ damage: 14 });
    views[0].update({ ...views[0].state, damage: 15 });
    await wait(1400);
    leave(0);
    expect(views[1].leader).toBe(false);
    await wait(4000);
    expect([views[1].leader, views[1].state.damage, stored.value.damage, views[1].settled]).toEqual([true, 19, 19, true]);
  });

  it('knows the save that was under way when the first one closed', async () => {
    answerLost = true;
    views[0].update({ ...views[0].state, damage: 15 });
    await wait(1400);
    expect(stored.value.damage).toBe(15);
    close(0);
    answerLost = false;
    await wait(4000);
    expect([views[1].state.damage, stored.value.damage, views[1].settled]).toEqual([15, 15, true]);
  });

  it('never stores over another device when it was opened later than the first one', async () => {
    leave(1);
    elsewhere({ damage: 25 });
    // The second window loads the new state, the first one still holds the old
    opened = stored.value;
    revision = stored.revision;
    gone.delete(1);
    draw(1);
    await wait(300);
    close(0);
    await wait(300);
    views[1].update({ ...views[1].state, inspiration: true });
    await wait(6000);
    expect([stored.value.damage, stored.value.inspiration, views[1].state.damage]).toEqual([25, true, 25]);
  });

  it('takes over a key only once it is stored', async () => {
    [0, 1].forEach(leave);
    [opened, revision, stored] = [emptyPlayState(), 0, { value: emptyPlayState(), revision: 0 }];
    gone.clear();
    draw(0);
    await wait(300);
    expect(views.map((view) => view.sectionKey)).toEqual([null, null]);
    views[0].update({ ...views[0].state, damage: 3 });
    await wait(2000);
    expect([views[0].sectionKey?.key, stored.value.damage]).toEqual([views[1].sectionKey?.key, 3]);
    expect(views[1].sectionKey).not.toBeNull();
  });

  it('tells both whether the member lost a change', async () => {
    elsewhere({ exhaustion: 2 });
    views[1].update({ ...views[1].state, exhaustion: 1 });
    expect(views.map((view) => view.stopped)).toEqual([false, false]);
    await wait(4000);
    expect(lost).toEqual([true, true]);
    expect(views.map((view) => view.stopped)).toEqual([true, true]);
  });

  it('tells the second one that its change is lost when that crossed the message', async () => {
    elsewhere({ exhaustion: 2 });
    // Only a DM role changed something in the first window
    views[0].update({ ...views[0].state, exhaustion: 1 }, true);
    await wait(1000);
    late = [];
    await wait(500);
    expect(lost).toEqual([false, null]);
    views[1].update({ ...views[1].state, damage: 12 });
    const waiting = late;
    late = null;
    waiting.forEach((deliver) => deliver());
    expect(lost).toEqual([false, true]);
  });

  it('lets the first one look for the newest state when the member comes back to it', async () => {
    await wait(60_000);
    elsewhere({ damage: 25 });
    shown.comeBack();
    await wait(500);
    expect(views.map((view) => [view.state.damage, view.settled])).toEqual([[25, true], [25, true]]);
    close(0);
    await wait(4000);
    expect([views[1].leader, stored.revision]).toEqual([true, 4]);
  });

  it('has it look also when a field was left focused in a window nobody sees, and later while one is filled in', async () => {
    await wait(60_000);
    hidden.focus();
    hidden.visibilityState = 'hidden';
    elsewhere({ damage: 25 });
    shown.comeBack();
    await wait(500);
    expect(views.map((view) => view.state.damage)).toEqual([25, 25]);
    // Side by side, the first one waits until its field is left
    hidden.visibilityState = 'visible';
    await wait(60_000);
    elsewhere({ damage: 26 });
    shown.comeBack();
    await wait(5000);
    expect(views[1].state.damage).toBe(25);
    hidden.blur();
    await wait(500);
    expect(views.map((view) => view.state.damage)).toEqual([26, 26]);
  });

  it('hears that damage only came back when a potion is taken back', async () => {
    views[0].update({ ...views[0].state, damage: 4 });
    await wait(200);
    expect(views[1].taken.current.state).toBeNull();
    views[0].update((now) => ({ ...now, damage: 10 }), false, true);
    await wait(200);
    expect([views[1].state.damage, views[1].taken.current.state?.damage]).toEqual([10, 10]);
  });

  it('shows what the first one holds, stored or not', async () => {
    views[0].update({ ...views[0].state, damage: 12 });
    await wait(200);
    expect([views[1].state.damage, views[1].settled]).toEqual([12, false]);
    await wait(2000);
    expect([views[1].state.damage, views[1].settled, stored.value.damage]).toEqual([12, true, 12]);
  });

  it('takes what another device stored in both windows, asked for by the first one alone', async () => {
    elsewhere({ damage: 25 });
    told.forEach((tell) => tell());
    await wait(1000);
    expect(views.map((view) => view.state.damage)).toEqual([25, 25]);
    expect([asked, stored.revision]).toEqual([[0], 4]);
  });
});
