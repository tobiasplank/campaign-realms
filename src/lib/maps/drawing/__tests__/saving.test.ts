import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DrawingDamagedError, DrawingRequestError } from '../client';
import { partsOf, removePart, setPart, setSecret } from '../merge';
import { HEARD_FOR_MS, openDrawing, SAVE_AFTER_MS, SAVE_AT_LATEST_MS, saveMark, type DrawingSaver } from '../saving';
import { setSettings, type DrawingSettings } from '../settings';
import { barrel, idOf, room } from './examples';
import { server } from './pieceServer';

vi.mock('../../../crypto/packing', () => import('../../../crypto/__tests__/packingInStep'));

const [A, B] = ['a'.repeat(16), 'b'.repeat(16)];
const CELLAR: DrawingSettings = { title: 'Old cellar', x: 0, y: 0, width: 40, height: 30, ground: 'meadow@1', cell: null, grid: null };

const add = (saver: DrawingSaver, writer: string, ...numbers: number[]) => saver.change(numbers.map((number) => setPart(saver.current().drawing, barrel(number), writer)));
const idsIn = (saver: DrawingSaver) => partsOf(saver.current().drawing).map((part) => part.id).sort();
const ids = (...numbers: number[]) => numbers.map(idOf);

describe('saving a drawing', () => {
  // The queue only
  beforeEach(() => void vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] }));
  afterEach(() => vi.useRealTimers());
  const settled = (saver: DrawingSaver) => vi.waitFor(() => expect(saver.state().saving).toBe(false));

  it('waits 5 seconds after the last change, but never longer than 30', async () => {
    const { store, saves } = server();
    const saver = await openDrawing(store);
    add(saver, A, 1);
    vi.advanceTimersByTime(SAVE_AFTER_MS - 1);
    add(saver, A, 2);
    vi.advanceTimersByTime(SAVE_AFTER_MS - 1);
    expect([saver.state().saving, saver.state().unsaved]).toEqual([false, true]);
    vi.advanceTimersByTime(1);
    await vi.waitFor(() => expect(saves()).toBe(1));
    await vi.waitFor(() => expect(saver.state().unsaved).toBe(false));
    for (let time = 0, part = 3; time < SAVE_AT_LATEST_MS; time += 4000, part += 1) {
      expect(saves()).toBe(1);
      add(saver, A, part);
      vi.advanceTimersByTime(4000);
    }
    await vi.waitFor(() => expect(saves()).toBe(2));
    saver.close();
  });

  it('gives everything back, settings included, also without a part', async () => {
    const { store, rows } = server();
    const first = await openDrawing(store);
    first.change([], setSettings(null, CELLAR, A));
    expect(await first.flush()).toBe(true);
    expect([...rows.keys()]).toEqual([0]);
    add(first, A, 1, 2);
    expect(await first.flush()).toBe(true);
    expect((await openDrawing(store)).current()).toEqual(first.current());
    // Nothing changed, nothing is sent
    expect(await first.flush()).toBe(true);
    expect(rows.get(0)?.revision).toBe(2);
  });

  it('keeps the changes of two who save at once', async () => {
    const { store } = server();
    const [first, second] = [await openDrawing(store), await openDrawing(store)];
    first.change([setPart(new Map(), room(1), A)], setSettings(null, CELLAR, A));
    second.change([setPart(new Map(), barrel(2), B)], setSettings(null, { ...CELLAR, title: 'Vault' }, B));
    expect(await Promise.all([first.flush(), second.flush()])).toEqual([true, true]);
    // Whoever came second already has both
    await first.refresh();
    await second.refresh();
    expect(first.current()).toEqual(second.current());
    expect(idsIn(first)).toEqual(ids(1, 2));
    expect(first.current().settings?.title).toBe('Vault');
    // One hides the room while the other moves it
    const hidden = setSecret(first.current().drawing, idOf(1), idOf(1), true, A);
    if (hidden) first.change([hidden]);
    second.change([setPart(second.current().drawing, room(1, { name: 'Hall' }), B)]);
    await first.flush();
    await second.flush();
    await first.refresh();
    expect(first.current()).toEqual(second.current());
    expect(partsOf(first.current().drawing)).toContainEqual(expect.objectContaining({ name: 'Hall', secret: true }));
  });

  it('takes a value that was set back to what it was before, although only the store tells', async () => {
    const { store } = server();
    const [first, second] = [await openDrawing(store), await openDrawing(store)];
    const decay = (saver: DrawingSaver, writer: string, value: number) => {
      const entry = setPart(saver.current().drawing, room(1, { decay: value }), writer);
      saver.change([entry]);
      return entry;
    };
    decay(first, A, 10);
    await first.flush();
    await second.refresh();
    const live = decay(first, A, 50);
    second.hear([live], null, 'first', new Map([[live.id, first.stampsOf(live)]]));
    // From here on the second hears nothing live
    decay(first, A, 10);
    await first.flush();
    second.change([setPart(second.current().drawing, { ...room(1, { decay: 50 }), name: 'Hall' }, B)]);
    await second.flush();
    await first.refresh();
    for (const saver of [first, second, await openDrawing(store)]) expect(partsOf(saver.current().drawing)).toMatchObject([{ name: 'Hall', decay: 10 }]);
  });

  it('stores what changes while it is saving the next time', async () => {
    const { store, during } = server();
    const saver = await openDrawing(store);
    add(saver, A, 1);
    during(async () => {
      add(saver, A, 2);
      const gone = removePart(saver.current().drawing, idOf(1), A);
      if (gone) saver.change([gone]);
    });
    expect(await saver.flush()).toBe(false);
    expect(await saver.flush()).toBe(true);
    expect(idsIn(await openDrawing(store))).toEqual(ids(2));
  });

  it('does not store again what arrived although the answer got lost', async () => {
    const { store, rows, failWith } = server();
    const saver = await openDrawing(store);
    add(saver, A, 1);
    failWith(new TypeError('network'), { stored: true });
    expect(await saver.flush()).toBe(false);
    expect(saver.state()).toMatchObject({ problem: 'waiting', unsaved: true });
    expect(await saver.flush()).toBe(true);
    expect(rows.get(0)?.revision).toBe(1);
    expect(saver.state()).toMatchObject({ problem: null, unsaved: false });
  });

  it('tries again by itself after a broken line, and stops without the right to save', async () => {
    const { store, saves, failWith } = server();
    const saver = await openDrawing(store);
    failWith(new DrawingRequestError(500, 'down'), { times: 2 });
    add(saver, A, 1);
    await saver.flush();
    expect(saver.state()).toMatchObject({ problem: 'waiting', message: 'down' });
    // Drawing on doesn't hurry it
    add(saver, A, 2);
    vi.advanceTimersByTime(5000);
    await vi.waitFor(() => expect(saves()).toBe(2));
    await settled(saver);
    vi.advanceTimersByTime(9999);
    expect(saves()).toBe(2);
    vi.advanceTimersByTime(1);
    await vi.waitFor(() => expect(saver.state()).toMatchObject({ problem: null, unsaved: false }));

    failWith(new DrawingRequestError(403, 'no right'));
    add(saver, A, 3);
    expect(await saver.flush()).toBe(false);
    expect(saver.state()).toMatchObject({ problem: 'stopped', message: 'no right', unsaved: true });
    add(saver, A, 4);
    vi.advanceTimersByTime(120_000);
    expect(await saver.flush()).toBe(false);
    expect(saves()).toBe(4);
  });

  it('says "saved" only when nothing is open', async () => {
    const { store, failWith } = server();
    const saver = await openDrawing(store);
    const mark = (begun = false) => saveMark(saver.state(), begun);
    expect([mark(), mark(true)]).toEqual(['saved', 'unsaved']);
    add(saver, A, 1);
    expect(mark()).toBe('unsaved');
    for (const error of [new TypeError('network'), new DrawingRequestError(401, ''), new DrawingRequestError(413, ''), new DrawingRequestError(500, '')]) {
      failWith(error);
      await saver.flush();
      expect(mark()).toBe('unsaved');
    }
    await saver.flush();
    expect(mark()).toBe('saved');
    // Another DM's change tells that this one may not save any more; nothing is open here
    store.load = () => Promise.reject(new DrawingRequestError(403, 'forbidden'));
    await saver.refresh();
    expect(saver.state().unsaved).toBe(false);
    expect([mark(), mark(true)]).toEqual(['stopped', 'stopped']);
    add(saver, A, 2);
    expect(mark()).toBe('stopped');
    expect(await saver.flush()).toBe(false);
  });

  it('tells what others changed', async () => {
    const { store } = server();
    const others: string[][] = [];
    const [first, second] = [await openDrawing(store), await openDrawing(store, { onOthers: (changed) => others.push([...changed]) })];
    add(first, A, 1);
    await first.flush();
    await second.refresh();
    expect(others).toEqual([ids(1)]);
  });

  it('goes on by itself after signing in again', async () => {
    const { store, failWith } = server();
    const saver = await openDrawing(store);
    failWith(new DrawingRequestError(401, 'sign in'));
    add(saver, A, 1);
    expect(await saver.flush()).toBe(false);
    expect(saver.state()).toMatchObject({ problem: 'waiting', message: 'sign in' });
    vi.advanceTimersByTime(5000);
    await vi.waitFor(() => expect(saver.state()).toMatchObject({ problem: null, unsaved: false }));
  });

  it('forgets the problem when loading shows that all is stored', async () => {
    const { store, failWith } = server();
    const saver = await openDrawing(store);
    failWith(new TypeError('network'), { stored: true });
    add(saver, A, 1);
    await saver.flush();
    await saver.refresh();
    expect(saver.state()).toMatchObject({ problem: null, unsaved: false });
  });

  it('gives up for a while when there is a conflict every time', async () => {
    const { store, saves, failWith } = server();
    const saver = await openDrawing(store);
    failWith(new DrawingRequestError(409, 'archived'), { times: 100 });
    add(saver, A, 1);
    expect(await saver.flush()).toBe(false);
    expect(saves()).toBe(6);
    expect(saver.state().problem).toBe('waiting');
    saver.close();
  });

  it('keeps the newest state of a part that stands in two pieces', async () => {
    const { store, rows } = server();
    const [first, second] = [await openDrawing(store), await openDrawing(store)];
    add(first, A, 1);
    await first.flush();
    const old = rows.get(0)?.content ?? new Uint8Array();
    first.change([setPart(first.current().drawing, barrel(1, { x: 9 }), A)]);
    await first.flush();
    rows.set(1, { revision: 1, content: old });
    await second.refresh();
    expect(second.state().unsaved).toBe(true);
    // By itself, nobody has to change anything
    vi.advanceTimersByTime(SAVE_AFTER_MS);
    await vi.waitFor(() => expect(second.state().unsaved).toBe(false));
    const third = await openDrawing(store);
    expect(partsOf(third.current().drawing)).toEqual([barrel(1, { x: 9 })]);
  });

  it('never writes over a piece that does not open or got older', async () => {
    const { store, rows, saves } = server();
    const saver = await openDrawing(store);
    add(saver, A, 1);
    await saver.flush();
    const first = rows.get(0);
    add(saver, A, 2);
    await saver.flush();
    if (first) rows.set(0, first);
    await saver.refresh();
    expect(saver.state().problem).toBe('stopped');
    add(saver, A, 3);
    expect(await saver.flush()).toBe(false);
    expect(saves()).toBe(2);
    rows.set(0, { revision: 3, content: new Uint8Array(9) });
    await expect(openDrawing(store)).rejects.toThrow(DrawingDamagedError);
  });

  describe('what others are still drawing', () => {
    const drawn = (number: number, x = 4) => [setPart(new Map(), barrel(number, { x }), B)];

    it('shows it at once and leaves saving to its author', async () => {
      const { store, saves } = server();
      const others: string[][] = [];
      const [author, saver] = [await openDrawing(store), await openDrawing(store, { onOthers: (changed) => others.push([...changed]) })];
      author.change(drawn(1));
      saver.hear(drawn(1), setSettings(null, CELLAR, B), 'author');
      expect([idsIn(saver), others, saver.state().unsaved]).toEqual([ids(1), [ids(1)], true]);
      expect(saver.unsaved()).toEqual({ entries: [], settings: null });
      // The same once more is nothing new
      saver.hear(drawn(1), null, 'author');
      expect(others).toHaveLength(1);
      await author.flush();
      await saver.refresh();
      saver.adopt();
      // The part is stored, the settings are not
      expect(saver.unsaved()).toEqual({ entries: [], settings: setSettings(null, CELLAR, B) });
      expect(saves()).toBe(1);
      saver.close();
    });

    it('saves it when the author left, and only theirs', async () => {
      const { store } = server();
      const saver = await openDrawing(store);
      saver.hear(drawn(1), null, 'gone');
      saver.hear(drawn(2), null, 'here');
      saver.adopt('gone');
      expect(saver.unsaved().entries.map(({ id }) => id)).toEqual(ids(1));
      // Without the wait after a change made here
      vi.advanceTimersByTime(0);
      await vi.waitFor(() => expect(saver.unsaved().entries).toEqual([]));
      expect(idsIn(await openDrawing(store))).toContain(idOf(1));
      saver.close();
    });

    it('says that all is stored only when that is true for the parts of others, too', async () => {
      const { store } = server();
      const [author, saver] = [await openDrawing(store), await openDrawing(store)];
      author.change(drawn(1));
      saver.hear(drawn(1), null, 'author');
      expect(saveMark(saver.state(), false)).toBe('unsaved');
      await author.flush();
      expect(saveMark(saver.state(), false)).toBe('unsaved');
      await saver.refresh();
      expect(saveMark(saver.state(), false)).toBe('saved');
      // What was known already comes a second time, late
      saver.hear(drawn(1), null, 'author');
      expect(saveMark(saver.state(), false)).toBe('saved');
      [author, saver].forEach((one) => one.close());
    });

    it('stores it once and loses nothing when all who stay take it over in the same moment', async () => {
      const { store, rows } = server();
      const [gone, ...stay] = [await openDrawing(store), await openDrawing(store), await openDrawing(store), await openDrawing(store)];
      gone.change(drawn(1), setSettings(null, CELLAR, B));
      for (const [index, saver] of stay.entries()) {
        saver.hear(drawn(1), setSettings(null, CELLAR, B), 'gone');
        // And each has something of their own that isn't stored
        add(saver, A, 5 + index);
        saver.adopt('gone');
      }
      gone.close();
      vi.advanceTimersByTime(0);
      for (const saver of stay) await vi.waitFor(() => expect(saver.unsaved().entries).toEqual([]));
      const opened = await openDrawing(store);
      expect(idsIn(opened)).toEqual(ids(1, 5, 6, 7));
      expect(opened.current().settings?.title).toBe('Old cellar');
      // One round each: nobody stored what the others had stored already
      expect(Math.max(...[...rows.values()].map(({ revision }) => revision))).toBeLessThanOrEqual(3);
      for (const saver of stay) {
        await saver.refresh();
        expect(saver.current().drawing).toEqual(opened.current().drawing);
        expect(saveMark(saver.state(), false)).toBe('saved');
        saver.close();
      }
    });

    it('saves it by itself when the server still does not know it after a while', async () => {
      const { store, saves } = server();
      const saver = await openDrawing(store);
      saver.hear(drawn(1), null, 'author');
      vi.advanceTimersByTime(HEARD_FOR_MS - 1);
      expect(saver.unsaved().entries).toEqual([]);
      vi.advanceTimersByTime(1);
      expect(saver.unsaved().entries).toHaveLength(1);
      vi.advanceTimersByTime(0);
      await vi.waitFor(() => expect(saves()).toBe(1));
      await settled(saver);
      expect(idsIn(await openDrawing(store))).toEqual(ids(1));
      // A change of a part in the same piece is stored along with it, so nobody saves it a second time
      add(saver, A, 2);
      saver.hear([setPart(saver.current().drawing, barrel(1, { x: 9 }), B)], null, 'author');
      await saver.flush();
      saver.adopt();
      expect(saver.state().unsaved).toBe(false);
      saver.close();
    });
  });
});
