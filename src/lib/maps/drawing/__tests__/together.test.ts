import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LiveType } from '../../../realtime/live';
import { turn } from '../../../crypto/__tests__/packingInStep';
import { packText } from '../../../crypto/packing';
import { partsOf, removePart, setPart } from '../merge';
import { openDrawing, SAVE_AFTER_MS, type DrawingSaver } from '../saving';
import { setSettings, type DrawingSettings } from '../settings';
import { ASK_AGAIN_MS, GONE_AFTER_MS, HOLD_FOR_MS, openTogether, packShared, parseChanges, parsePresence, RENEW_EVERY_MS, unpackShared, UPDATE_EVERY_MS, type Together, type TogetherState } from '../together';
import { inDrawingOrder, type RoomPart } from '../parts';
import { barrel, idOf, room } from './examples';
import { server } from './pieceServer';

vi.mock('../../../crypto/packing', () => import('../../../crypto/__tests__/packingInStep'));

const CELLAR: DrawingSettings = { title: 'Old cellar', x: 0, y: 0, width: 40, height: 30, ground: 'meadow@1', cell: null, grid: null };

/** Repeatable random numbers from 0 to 1 */
function numbers(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
    return state / 2_147_483_648;
  };
}

interface Editor {
  name: string;
  writer: string;
  saver: DrawingSaver;
  together: Together;
  state: () => TogetherState;
  draw: (number: number, x?: number) => void;
  parts: () => unknown[];
}

/** Who sent changes the others can't read; stays empty */
const unread: string[] = [];

/** The relay between open editors: everyone but the sender gets a packet, as often and as late as `fate` says */
function relay(store: Parameters<typeof openDrawing>[0]) {
  const open = new Map<string, Editor>();
  const sent: { from: string; type: string; entries: number }[] = [];
  /** Waits in ms, one for each copy that arrives */
  let fate = (): number[] => [0];
  const lost: string[] = [];
  /** Without a line: neither sends nor hears */
  const cut = new Set<string>();
  /** What an editor stores of a half typed text when it loses the part */
  const typed = new Map<string, () => void>();
  let refuse: 'answer' | 'error' | null = null;
  const pass = (from: string, type: LiveType, content: unknown) => {
    for (const [name, editor] of open) {
      if (name === from || cut.has(name)) continue;
      for (const wait of fate()) setTimeout(() => open.has(name) && editor.together.receive({ type, session: from, from: `user of ${from}` }, content), wait);
    }
  };
  const join = async (name: string): Promise<Editor> => {
    const saver = await openDrawing(store, { writer: `${name}0`.repeat(8) });
    let state: TogetherState = { peers: [], broken: false };
    const together = openTogether({
      saver,
      session: name,
      onLost: (id, userId) => {
        lost.push(`${name}: ${id.slice(-1)} an ${userId}`);
        typed.get(name)?.();
      },
      onState: (next) => void (state = next),
      send: async (type, content) => {
        sent.push({ from: name, type, entries: 'entries' in content && Array.isArray(content.entries) ? content.entries.length : 0 });
        if (refuse === 'error') throw new TypeError('network');
        if (refuse || cut.has(name)) return false;
        if ('entries' in content && !parseChanges(JSON.parse(JSON.stringify(content)))) unread.push(name);
        pass(name, type, JSON.parse(JSON.stringify(content)));
        return true;
      },
    });
    const editor: Editor = {
      name,
      writer: name.repeat(16),
      saver,
      together,
      state: () => state,
      draw: (number, x = 4) => {
        saver.change([setPart(saver.current().drawing, barrel(number, { x }), editor.writer)]);
        together.changed([idOf(number)]);
      },
      parts: () => inDrawingOrder(partsOf(saver.current().drawing)),
    };
    open.set(name, editor);
    together.joined();
    return editor;
  };
  /** Closed without a word, as when the device loses its power */
  const vanish = (editor: Editor) => {
    open.delete(editor.name);
    editor.together.close();
    editor.saver.close();
  };
  return { join, vanish, sent, lost, cut, typed, leave: (editor: Editor) => (vanish(editor), pass(editor.name, 'bye', null)), withFate: (next: typeof fate) => void (fate = next), refusing: (how: typeof refuse) => void (refuse = how) };
}

describe('drawing together', () => {
  beforeEach(() => void vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] }));
  afterEach(() => {
    vi.useRealTimers();
    expect(unread).toEqual([]);
  });
  /** Lets time pass in small steps, so that promises get their turn between timers */
  const pass = async (ms: number, step = 50) => {
    for (let gone = 0; gone < ms; gone += step) {
      await vi.advanceTimersByTimeAsync(step);
      await turn();
    }
  };

  it('shows a change to the others within a moment, and only its author saves it', async () => {
    const { store, rows, saves } = server();
    const { join, vanish } = relay(store);
    const [ada, ben] = [await join('a'), await join('b')];
    await pass(100);
    expect(ben.state()).toEqual({ peers: [{ session: 'a', userId: 'user of a', holds: null, busy: false, finishing: false }], broken: false });
    ada.draw(1);
    ada.saver.change([], setSettings(null, CELLAR, ada.writer));
    ada.together.changed([null]);
    await pass(UPDATE_EVERY_MS * 2);
    expect([ben.parts(), ben.saver.current().settings?.title]).toEqual([[barrel(1)], 'Old cellar']);
    expect(rows.size).toBe(0);
    await pass(SAVE_AFTER_MS + 1000);
    // The signal to load comes only once it is stored
    expect(rows.size).toBeGreaterThan(0);
    await ben.saver.refresh();
    // Long after the time a browser would take it over
    for (let minute = 0; minute < 2; minute += 1) await pass(60_000, 1000);
    expect(saves()).toBe(1);
    [ada, ben].forEach(vanish);
  });

  it.each([
    ['says goodbye', 'leave', 500],
    ['falls silent', 'vanish', HOLD_FOR_MS + RENEW_EVERY_MS + 500],
  ] as const)('stores what somebody has drawn right before they are gone: %s', async (_, how, after) => {
    const { store, rows, saves } = server();
    const line = relay(store);
    const [ada, ben, eve] = [await line.join('a'), await line.join('b'), await line.join('c')];
    await pass(100);
    ada.draw(1);
    await pass(UPDATE_EVERY_MS * 2);
    expect([ben.parts(), rows.size, ben.saver.state().unsaved]).toEqual([[barrel(1)], 0, true]);
    line[how](ada);
    await pass(after);
    await vi.waitFor(() => expect(rows.size).toBeGreaterThan(0));
    for (const { saver } of [ben, eve]) {
      await saver.flush();
      await saver.refresh();
      expect(saver.state()).toMatchObject({ unsaved: false, problem: null });
    }
    expect(partsOf((await openDrawing(store)).current().drawing)).toEqual([barrel(1)]);
    // Both took it over; the second finds it stored
    expect([rows.get(1)?.revision ?? rows.get(0)?.revision, saves() <= 2]).toEqual([1, true]);
    [ben, eve].forEach(line.vanish);
  });

  it('sends nothing but a question now and then to an empty room', async () => {
    const { store } = server();
    const { join, vanish, sent } = relay(store);
    const ada = await join('a');
    for (let part = 1; part <= 20; part += 1) {
      ada.draw(part);
      await pass(1000, 250);
    }
    expect(sent.map(({ type }) => type)).toEqual(['hello']);
    await pass(ASK_AGAIN_MS, 500);
    ada.draw(21);
    await pass(100);
    expect(sent.map(({ type }) => type)).toEqual(['hello', 'hello']);
    vanish(ada);
  });

  it('gives whoever joins what is not stored yet', async () => {
    const { store } = server();
    const { join, vanish } = relay(store);
    const ada = await join('a');
    ada.draw(1);
    await ada.saver.flush();
    ada.draw(2);
    await pass(100);
    const ben = await join('b');
    expect(ben.parts()).toEqual([barrel(1)]);
    await pass(UPDATE_EVERY_MS * 2);
    expect(ben.parts()).toEqual([barrel(1), barrel(2)]);
    [ada, ben].forEach(vanish);
  });

  it('keeps what an author drew who is gone before it was stored', async () => {
    for (const how of ['leave', 'vanish'] as const) {
      const { store } = server();
      const room = relay(store);
      const [ada, ben] = [await room.join('a'), await room.join('b')];
      await pass(100);
      ada.draw(1);
      await pass(UPDATE_EVERY_MS * 2);
      room[how](ada);
      await pass(how === 'leave' ? 100 : GONE_AFTER_MS + RENEW_EVERY_MS, 100);
      expect(ben.state().peers).toEqual([]);
      await pass(SAVE_AFTER_MS + 500);
      await vi.waitFor(async () => expect(partsOf((await openDrawing(store)).current().drawing)).toEqual([barrel(1)]));
      room.vanish(ben);
    }
  });

  it.each(['answer', 'error'] as const)('sends again what did not get through, and says so when it lasts (%s)', async (how) => {
    const { store } = server();
    const { join, vanish, refusing, sent } = relay(store);
    const [ada, ben] = [await join('a'), await join('b')];
    await pass(100);
    refusing(how);
    // Also when the first packet that fails is only a sign of life
    if (how === 'error') await pass(RENEW_EVERY_MS);
    ada.draw(1);
    await pass(300);
    expect([ada.state().broken, ben.parts()]).toEqual([false, []]);
    await pass(2500);
    expect(ada.state().broken).toBe(true);
    const before = sent.length;
    // Drawing on doesn't hurry it
    for (let x = 0; x < 10; x += 1) ada.draw(1, x);
    expect(sent).toHaveLength(before);
    refusing(null);
    await pass(5500);
    expect([ada.state().broken, ben.parts()]).toEqual([false, [barrel(1, { x: 9 })]]);
    [ada, ben].forEach(vanish);
  });

  it('catches up after a broken line, in both directions', async () => {
    const { store } = server();
    const { join, vanish, withFate } = relay(store);
    const [ada, ben] = [await join('a'), await join('b')];
    await pass(100);
    withFate(() => []);
    ben.together.lost();
    expect(ben.state().broken).toBe(true);
    ada.draw(1);
    ben.draw(2);
    await pass(1000);
    expect([ada.parts(), ben.parts()]).toEqual([[barrel(1)], [barrel(2)]]);
    withFate(() => [0]);
    ben.together.joined();
    await pass(1000);
    expect(ben.state().broken).toBe(false);
    expect(ben.parts()).toEqual([barrel(1), barrel(2)]);
    expect(ada.parts()).toEqual(ben.parts());
    [ada, ben].forEach(vanish);
  });

  describe('who holds what', () => {
    const holds = (editor: Editor) => editor.state().peers.map((peer) => peer.holds);

    it('shows it to the others, and frees it when they let go, leave or fall silent', async () => {
      const { store } = server();
      const { join, vanish, leave, sent } = relay(store);
      const [ada, ben] = [await join('a'), await join('b')];
      await pass(100);
      ada.together.hold(idOf(1));
      await pass(100);
      expect(holds(ben)).toEqual([idOf(1)]);
      const before = sent.length;
      ada.together.hold(idOf(1));
      await pass(100);
      expect(sent).toHaveLength(before);
      // Resting on it keeps the frame
      await pass(HOLD_FOR_MS * 3, 250);
      expect(holds(ben)).toEqual([idOf(1)]);
      ada.together.hold(null);
      ada.together.finishing(true);
      await pass(100);
      expect(ben.state().peers).toEqual([{ session: 'a', userId: 'user of a', holds: null, busy: false, finishing: true }]);
      ada.together.hold(idOf(2));
      await pass(100);
      vanish(ada);
      await pass(HOLD_FOR_MS + RENEW_EVERY_MS, 250);
      expect(ben.state().peers).toEqual([{ session: 'a', userId: 'user of a', holds: null, busy: false, finishing: false }]);
      const cem = await join('c');
      cem.together.hold(idOf(3));
      await pass(200);
      expect(holds(ben)).toContain(idOf(3));
      leave(cem);
      await pass(100);
      expect(holds(ben)).not.toContain(idOf(3));
      vanish(ben);
    });

    it('tells a newcomer', async () => {
      const { store } = server();
      const { join, vanish } = relay(store);
      const ada = await join('a');
      ada.together.hold(idOf(1));
      await pass(100);
      const ben = await join('b');
      await pass(200);
      expect(holds(ben)).toEqual([idOf(1)]);
      [ada, ben].forEach(vanish);
    });

    it('gives a part both grabbed at once to one of them', async () => {
      const { store } = server();
      const { join, vanish, lost, withFate } = relay(store);
      const [ada, ben] = [await join('a'), await join('b')];
      await pass(100);
      withFate(() => [300]);
      ada.together.hold(idOf(1));
      ben.together.hold(idOf(1));
      await pass(1000);
      expect(lost).toEqual(['b: 1 an user of a']);
      expect([holds(ada), holds(ben)]).toEqual([[null], [idOf(1)]]);
      [ada, ben].forEach(vanish);
    });

    it('lets everyone take a part that is only picked, and take it back', async () => {
      const { store } = server();
      const { join, vanish, lost } = relay(store);
      const [ada, ben] = [await join('a'), await join('b')];
      await pass(100);
      ada.together.hold(idOf(1));
      await pass(100);
      for (const [taker, other] of [[ben, ada], [ada, ben], [ben, ada]]) {
        taker.together.hold(idOf(1));
        await pass(100);
        expect([holds(taker), holds(other)]).toEqual([[null], [idOf(1)]]);
      }
      expect(lost).toEqual(['a: 1 an user of b', 'b: 1 an user of a', 'a: 1 an user of b']);
      [ada, ben].forEach(vanish);
    });

    it('keeps others out only while something of it is changed', async () => {
      const { store } = server();
      const { join, vanish, lost } = relay(store);
      const [ada, ben] = [await join('a'), await join('b')];
      await pass(100);
      ada.together.busy(true);
      ada.together.hold(idOf(1));
      ada.together.busy(true);
      await pass(100);
      expect(ben.state().peers[0]).toMatchObject({ holds: idOf(1), busy: true });
      ben.together.hold(idOf(1));
      await pass(100);
      expect([holds(ada), holds(ben), lost]).toEqual([[null], [idOf(1)], []]);
      ada.together.busy(false);
      await pass(100);
      expect(ben.state().peers[0]).toMatchObject({ holds: idOf(1), busy: false });
      ben.together.hold(idOf(1));
      await pass(100);
      expect([holds(ada), lost]).toEqual([[idOf(1)], ['a: 1 an user of b']]);
      // Being busy ends with what it was about
      ben.together.busy(true);
      ben.together.hold(idOf(2));
      await pass(100);
      expect(ada.state().peers[0]).toMatchObject({ holds: idOf(2), busy: false });
      [ada, ben].forEach(vanish);
    });

    it('leaves it with whoever began to change it before hearing that somebody else picked it', async () => {
      const { store } = server();
      const { join, vanish, lost, withFate } = relay(store);
      const [ada, ben] = [await join('a'), await join('b')];
      await pass(100);
      ada.together.hold(idOf(1));
      await pass(100);
      withFate(() => [300]);
      ben.together.hold(idOf(1));
      ada.together.pull({ by: { x: 1, y: 0 } });
      await pass(1500);
      expect([holds(ada), holds(ben), lost]).toEqual([[null], [idOf(1)], ['b: 1 an user of a']]);
      // Still its own once it is done
      ada.together.pull(null);
      await pass(RENEW_EVERY_MS * 2);
      expect([holds(ada), holds(ben), lost.length]).toEqual([[null], [idOf(1)], 1]);
      [ada, ben].forEach(vanish);
    });

    it('gives it to exactly one when both begin to change it at once', async () => {
      const { store } = server();
      const { join, vanish, lost, withFate } = relay(store);
      const [ada, ben] = [await join('a'), await join('b')];
      await pass(100);
      ada.together.hold(idOf(1));
      await pass(100);
      withFate(() => [300]);
      ben.together.hold(idOf(1));
      ben.together.busy(true);
      ada.together.busy(true);
      await pass(2000);
      expect(lost).toHaveLength(1);
      expect([holds(ada), holds(ben)]).toEqual(lost[0].startsWith('a') ? [[idOf(1)], [null]] : [[null], [idOf(1)]]);
      [ada, ben].forEach(vanish);
    });

    it('leaves it with whoever took it while the one before was asleep', async () => {
      const { store } = server();
      const { join, vanish, lost, withFate } = relay(store);
      const [ada, ben] = [await join('a'), await join('b')];
      await pass(100);
      ada.together.hold(idOf(1));
      ada.together.busy(true);
      await pass(100);
      // Nothing gets through in either direction, as with a closed laptop
      withFate(() => []);
      await pass(HOLD_FOR_MS + RENEW_EVERY_MS, 250);
      expect(holds(ben)).toEqual([null]);
      ben.together.hold(idOf(1));
      await pass(100);
      withFate(() => [0]);
      await pass(RENEW_EVERY_MS * 2, 250);
      expect(lost).toEqual(['a: 1 an user of b']);
      expect([holds(ada), holds(ben)]).toEqual([[idOf(1)], [null]]);
      [ada, ben].forEach(vanish);
    });
  });

  describe('what somebody pulls at', () => {
    const pulls = (editor: Editor) => [...editor.together.pulled()];

    it('shows it while it moves, and only the end is stored', async () => {
      const { store, saves } = server();
      const { join, vanish, sent } = relay(store);
      const [ada, ben] = [await join('a'), await join('b')];
      await pass(100);
      ada.draw(1);
      await pass(300);
      ada.together.hold(idOf(1));
      const before = sent.length;
      for (let step = 1; step <= 100; step += 1) {
        ada.together.pull({ by: { x: step / 10, y: 0 } });
        await pass(20, 20);
      }
      await pass(UPDATE_EVERY_MS);
      expect(pulls(ben)).toEqual([[idOf(1), { by: { x: 10, y: 0 } }]]);
      // Two seconds: four times a second and the signs of life
      expect(sent.length - before).toBeLessThanOrEqual(12);
      expect([ben.parts(), saves()]).toEqual([[barrel(1)], 0]);
      ada.draw(1, 14);
      ada.together.pull(null);
      await pass(UPDATE_EVERY_MS);
      // Not moved twice between the change and the next sign of life
      expect([ben.parts(), pulls(ben)]).toEqual([[barrel(1, { x: 14 })], []]);
      [ada, ben].forEach(vanish);
    });

    it('forgets it when it is dropped or its editor falls silent, and lets nobody take it before', async () => {
      const { store } = server();
      const { join, vanish } = relay(store);
      const [ada, ben] = [await join('a'), await join('b')];
      await pass(100);
      const pull = async () => {
        ada.together.hold(idOf(1));
        ada.together.pull({ part: barrel(1, { turn: 45 }) });
        await pass(UPDATE_EVERY_MS * 2);
        expect(pulls(ben)).toEqual([[idOf(1), { part: barrel(1, { turn: 45 }) }]]);
      };
      await pull();
      ada.together.pull(null);
      await pass(UPDATE_EVERY_MS * 2);
      expect(pulls(ben)).toEqual([]);
      await pull();
      // Nobody takes it out of a hand
      ben.together.hold(idOf(1));
      expect(pulls(ben)).toHaveLength(1);
      vanish(ada);
      await pass(HOLD_FOR_MS + RENEW_EVERY_MS, 250);
      expect(pulls(ben)).toEqual([]);
      vanish(ben);
    });

    it('leaves out a part that is too large, and what is not held', async () => {
      const { store } = server();
      const { join, vanish } = relay(store);
      const [ada, ben] = [await join('a'), await join('b')];
      await pass(100);
      ada.together.pull({ by: { x: 1, y: 1 } });
      await pass(UPDATE_EVERY_MS * 2);
      expect(pulls(ben)).toEqual([]);
      ada.together.hold(idOf(2));
      ada.together.pull({ part: { id: idOf(2), kind: 'line', order: 0, line: 'path', material: 'earth@1', width: 1, points: Array.from({ length: 900 }, (_, x) => ({ x: x / 10, y: 1.234 })) } });
      await pass(UPDATE_EVERY_MS * 2);
      expect([pulls(ben), ben.state().peers[0]?.holds]).toEqual([[], idOf(2)]);
      [ada, ben].forEach(vanish);
    });
  });

  it('splits many changes into packets that fit', async () => {
    const { store } = server();
    const { join, vanish, sent } = relay(store);
    const [ada, ben] = [await join('a'), await join('b')];
    await pass(100);
    const all = Array.from({ length: 450 }, (_, index) => index + 1);
    ada.saver.change(all.map((number) => setPart(new Map(), barrel(number), ada.writer)));
    ada.together.changed(all.map(idOf));
    await pass(UPDATE_EVERY_MS * 5);
    expect(sent.filter(({ type }) => type === 'update').map(({ entries }) => entries)).toEqual([200, 200, 50]);
    expect(ben.parts()).toHaveLength(450);
    [ada, ben].forEach(vanish);
  });

  it.each([1, 2, 3, 4, 5, 6])('ends the same for all with lost, doubled and late packets (%i)', async (seed) => {
    const random = numbers(seed);
    const { store } = server();
    const { join, vanish, withFate } = relay(store);
    const editors = [await join('a'), await join('b'), await join('c')];
    withFate(() => Array.from({ length: random() < 0.3 ? 0 : random() < 0.3 ? 2 : 1 }, () => Math.floor(random() * 3000)));
    for (let turn = 0; turn < 60; turn += 1) {
      const editor = editors[Math.floor(random() * 3)];
      const number = 1 + Math.floor(random() * 8);
      const gone = random() < 0.2 ? removePart(editor.saver.current().drawing, idOf(number), editor.writer) : null;
      if (gone) {
        editor.saver.change([gone]);
        editor.together.changed([gone.id]);
      } else editor.draw(number, Math.floor(random() * 30));
      if (random() < 0.1) editor.together.lost();
      else if (random() < 0.3) editor.together.joined();
      await pass(Math.floor(random() * 800), 100);
    }
    for (const editor of editors) editor.together.joined();
    await pass(4000, 100);
    // What one stores can make another put two changes together, which is stored in turn
    for (let round = 0; round < 3 || (round < 20 && editors.some(({ saver }) => saver.state().unsaved)); round += 1) {
      for (const { saver } of editors) await saver.flush();
      for (const { saver } of editors) await saver.refresh();
      await pass(500, 100);
    }
    const stored = (await openDrawing(store)).current().drawing;
    for (const { saver } of editors) {
      expect(saver.current().drawing).toEqual(stored);
      expect(saver.state()).toMatchObject({ unsaved: false, problem: null });
    }
    editors.forEach(vanish);
  });

  /** Waits for work that needs time to pass */
  const through = async (work: Promise<unknown>) => {
    let done = false;
    void work.finally(() => (done = true));
    while (!done) await pass(50);
  };
  const roomOf = ({ saver }: Editor): RoomPart => {
    const part = saver.current().drawing.get(idOf(1))?.part;
    if (part?.kind !== 'room') throw new Error('no room');
    return part;
  };
  const setRoom = (editor: Editor, change: Partial<RoomPart>) => {
    editor.saver.change([setPart(editor.saver.current().drawing, { ...roomOf(editor), ...change }, editor.writer)]);
    editor.together.changed([idOf(1)]);
  };
  /** Two in a drawing with one stored room */
  const inOneRoom = async (names: readonly string[], slowly = () => 0) => {
    const { store } = server();
    const line = relay({ ...store, load: async (known) => (await new Promise((resolve) => setTimeout(resolve, slowly())), store.load(known)) });
    const opened = line.join(names[0]);
    await pass(100);
    const first = await opened;
    first.saver.change([setPart(new Map(), room(1), first.writer)], setSettings(null, CELLAR, first.writer));
    await through(first.saver.flush());
    const editors = [first];
    for (const name of names.slice(1)) {
      const joining = line.join(name);
      await pass(100);
      editors.push(await joining);
    }
    await pass(1000);
    return { ...line, store, editors };
  };

  it.each([1, 2, 3].flatMap((changes) => [50, 400].flatMap((slow) => [['a', 'b'], ['b', 'a']].map((names) => [changes, slow, names] as const))))('keeps what was typed and what others changed while the line was broken (%i changes, %i ms, %j)', async (changes, slow, names) => {
    let wait = 0;
    const { editors, cut, typed, lost, withFate, vanish } = await inOneRoom(names, () => wait);
    const [ada, ben] = editors;
    withFate(() => [100]);
    ada.together.hold(idOf(1));
    ada.together.busy(true);
    typed.set(ada.name, () => setRoom(ada, { name: 'Hall' }));
    await pass(1000);
    cut.add(ada.name);
    ada.together.lost();
    await pass(HOLD_FOR_MS + RENEW_EVERY_MS + 1000);
    ben.together.hold(idOf(1));
    ben.together.busy(true);
    const [floor, decay, wall] = ['marble@1', changes > 1 ? 50 : 0, changes > 2 ? 'wood@1' : 'stone-wall@1'];
    setRoom(ben, { floor });
    if (changes > 1) setRoom(ben, { decay });
    if (changes > 2) setRoom(ben, { wall });
    ben.together.busy(false);
    await pass(SAVE_AFTER_MS + 3000);
    wait = slow;
    cut.delete(ada.name);
    ada.together.joined();
    await pass(12_000);
    expect(lost).toHaveLength(1);
    for (const editor of editors) expect(roomOf(editor)).toMatchObject({ name: 'Hall', floor, decay, wall });
    editors.forEach(vanish);
  });

  it.each([0, 100, 400])('keeps both when a part changes hands and packets take %i ms', async (way) => {
    const { editors, typed, withFate, vanish } = await inOneRoom(['a', 'b']);
    const [ada, ben] = editors;
    withFate(() => [way]);
    ada.together.hold(idOf(1));
    typed.set('a', () => setRoom(ada, { name: 'Hall' }));
    await pass(1000);
    ben.together.hold(idOf(1));
    setRoom(ben, { floor: 'marble@1' });
    await pass(3000);
    for (const editor of editors) expect(roomOf(editor)).toMatchObject({ name: 'Hall', floor: 'marble@1' });
    editors.forEach(vanish);
  });

  it('lets somebody set back what another changed a moment before', async () => {
    const { editors, vanish } = await inOneRoom(['a', 'b']);
    const [ada, ben] = editors;
    setRoom(ada, { decay: 50 });
    await pass(500);
    setRoom(ben, { decay: 0 });
    await pass(500);
    expect(editors.map((editor) => roomOf(editor).decay)).toEqual([0, 0]);
    // A second change nobody saw yet stays on top of that
    setRoom(ada, { decay: 70 });
    setRoom(ben, { name: 'Hall' });
    await pass(1000);
    for (const editor of editors) expect(roomOf(editor)).toMatchObject({ decay: 70, name: 'Hall' });
    editors.forEach(vanish);
  });

  it.each([0, 400])('ends the same for both when they change the same field at once (%i ms)', async (way) => {
    const { editors, withFate, vanish } = await inOneRoom(['a', 'b']);
    const [ada, ben] = editors;
    withFate(() => [way]);
    setRoom(ada, { name: 'Hall', decay: 20 });
    setRoom(ben, { name: 'Vault', wall: 'wood@1' });
    await pass(8000);
    expect(roomOf(ada)).toEqual(roomOf(ben));
    expect(roomOf(ada)).toMatchObject({ name: 'Vault', decay: 20, wall: 'wood@1' });
    editors.forEach(vanish);
  });

  it.each([1, 2, 3, 4, 5, 6, 7, 8])('never loses a field three change at once, with lost, doubled and late packets (%i)', async (seed) => {
    const random = numbers(seed);
    const { editors, store, withFate, cut, vanish } = await inOneRoom(['b', 'a', 'c']);
    withFate(() => Array.from({ length: random() < 0.3 ? 0 : random() < 0.3 ? 2 : 1 }, () => Math.floor(random() * 3000)));
    const last: Partial<RoomPart>[] = [{}, {}, {}];
    for (let turn = 0; turn < 60; turn += 1) {
      const who = Math.floor(random() * 3);
      const value = Math.floor(random() * 100);
      const change = [{ name: `Hall ${value}` }, { decay: value }, { floor: `marble@${value + 1}` }][who];
      setRoom(editors[who], change);
      Object.assign(last[who], change);
      const one = editors[Math.floor(random() * 3)];
      if (random() < 0.15) {
        cut.add(one.name);
        one.together.lost();
      } else if (random() < 0.3) {
        cut.delete(one.name);
        one.together.joined();
      }
      if (random() < 0.15) void one.saver.flush();
      await pass(Math.floor(random() * 1500), 100);
    }
    cut.clear();
    withFate(() => [100]);
    for (const editor of editors) editor.together.joined();
    // What is put together anew goes round once more, and that comes to an end
    for (let round = 0; round < 4; round += 1) {
      await pass(4000, 100);
      for (const { saver } of editors) await through(saver.flush());
      for (const { saver } of editors) await through(saver.refresh());
    }
    expect(editors.map(({ saver }) => saver.state().unsaved)).toEqual([false, false, false]);
    const stored = (await openDrawing(store)).current().drawing;
    for (const editor of editors) expect(editor.saver.current().drawing).toEqual(stored);
    expect(roomOf(editors[0])).toMatchObject(Object.assign({}, ...last));
    editors.forEach(vanish);
  }, 20_000);

  it.each([['a', 'b'], ['b', 'a']].flatMap((names) => [-1, 1000, 3000].map((after) => [names, after] as const)))('stores what was put together from two although one of them crashes (%j, %i ms after coming back)', async (names, after) => {
    const { editors, store, cut, vanish } = await inOneRoom(names);
    const [ada, ben] = editors;
    cut.add(ben.name);
    ben.together.lost();
    setRoom(ada, { name: 'Hall' });
    await through(ada.saver.flush());
    // More changes than the other made, so this state of the room wins and only lacks the name
    for (const decay of [10, 20, 30]) setRoom(ben, { decay });
    cut.delete(ben.name);
    ben.together.joined();
    if (after > 0) {
      await pass(after);
      vanish(ben);
    }
    await pass(SAVE_AFTER_MS + 1000);
    for (let round = 0; round < 40 && ada.saver.state().unsaved; round += 1) await pass(250);
    // As the signal of a save makes every page do
    await through(ada.saver.refresh());
    expect(ada.saver.state()).toMatchObject({ unsaved: false, problem: null });
    expect(roomOf(ada)).toMatchObject({ name: 'Hall', decay: 30 });
    expect((await openDrawing(store)).current().drawing.get(idOf(1))?.part).toMatchObject({ name: 'Hall', decay: 30 });
    editors.forEach(vanish);
  });

  it('reads only packets it knows', async () => {
    const entry = setPart(new Map(), barrel(1), 'a'.repeat(16));
    const settings = setSettings(null, CELLAR, 'a'.repeat(16));
    const read = async (value: object) => parseChanges(await unpackShared(await packShared(value)));
    expect(await read({ entries: [entry] })).toEqual({ entries: [entry], settings: null, stamps: new Map() });
    expect(await read({ entries: [], settings })).toEqual({ entries: [], settings, stamps: new Map() });
    const known = { id: idOf(1), step: 2, writer: 'a'.repeat(16), set: [{ field: 'x+y+width+height', step: 3, writer: 'b'.repeat(16) }, { field: `opening ${idOf(5)}`, step: 4, writer: 'b'.repeat(16) }] };
    const later = { ...entry, step: 4 };
    expect((await read({ entries: [later], stamps: [known] }))?.stamps).toEqual(new Map([[idOf(1), { made: { step: 2, writer: 'a'.repeat(16) }, set: new Map(known.set.map(({ field, ...stamp }) => [field, stamp])) }]]));
    const [one] = known.set;
    // Later than the part itself, or about a part that isn't in it: no change after it could win
    for (const wrong of [{ ...known, step: 5 }, { ...known, set: [{ ...known.set[0], step: 5 }] }, { ...known, id: idOf(2) }]) expect(await read({ entries: [later], stamps: [wrong] })).toBeNull();
    for (const wrong of [{}, [{ ...known, id: 'x' }], [{ ...known, step: 0 }], [{ ...known, writer: 'a' }], [{ id: idOf(1), step: 1 }], [known, known], [{ ...known, more: 1 }], ...[{ ...one, writer: 'b' }, { ...one, step: 0 }, { ...one, field: 'opening x' }, { ...one, field: 'x'.repeat(41) }, { ...one, more: 1 }].map((set) => [{ ...known, set: [set] }]), [{ ...known, set: Array.from({ length: 201 }, () => one) }]]) expect(await read({ entries: [later], stamps: wrong })).toBeNull();
    for (const wrong of [{}, { settings }, { entries: {} }, { entries: [], more: 1 }, { entries: [{ ...entry, more: 1 }] }, { entries: [], settings: { ...settings, width: -1 } }, { entries: Array.from({ length: 201 }, () => entry) }]) expect(await read(wrong)).toBeNull();
    expect(parsePresence({})).toEqual({ hold: null, finishing: false });
    expect(parsePresence({ hold: { id: idOf(1), turn: 2 }, finishing: true })).toEqual({ hold: { id: idOf(1), turn: 2 }, finishing: true });
    for (const pull of [{ by: { x: -1, y: 2.5 } }, { part: barrel(1) }]) expect(parsePresence({ hold: { id: idOf(1), turn: 0, busy: true, pull } })?.hold?.pull).toEqual(pull);
    // Pulled at, but not busy
    expect(parsePresence({ hold: { id: idOf(1), turn: 0, pull: { by: { x: 1, y: 1 } } } })).toBeNull();
    // Another part than the held one, both at once, neither, no numbers
    for (const pull of [{ part: barrel(2) }, { part: barrel(1), by: { x: 0, y: 0 } }, {}, { by: { x: 1 } }, { by: { x: 1, y: null } }, { by: { x: 1, y: 1, z: 1 } }]) expect(parsePresence({ hold: { id: idOf(1), turn: 0, busy: true, pull } })).toBeNull();
    for (const wrong of [null, { more: 1 }, { finishing: false }, { hold: null }, { hold: { id: 'x', turn: 0 } }, { hold: { id: idOf(1) } }, { hold: { id: idOf(1), turn: -1 } }, { hold: { id: idOf(1), turn: 0, busy: false } }, { hold: { id: idOf(1), turn: 0, more: 1 } }]) expect(parsePresence(wrong)).toBeNull();
    expect(await unpackShared(await packText('{'))).toBeNull();
    expect(await unpackShared(new Uint8Array([1, 2, 3]))).toBeNull();
  });
});
