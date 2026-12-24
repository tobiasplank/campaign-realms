import { describe, expect, it } from 'vitest';
import { isWriter, mergeEntries, newWriter, parseEntries, parseEntry, partsOf, removePart, replaces, setPart, STEP_MAX, tooManyParts, withoutMarks, type Drawing, type DrawingEntry } from '../merge';
import { DRAWING_LIMITS } from '../parts';
import { barrel, idOf } from './examples';

const ANNA = 'a'.repeat(16);
const BEN = 'b'.repeat(16);
const HELPER = 'c'.repeat(16);

const drawingOf = (...entries: DrawingEntry[]): Drawing => mergeEntries(new Map(), entries).drawing;
const sorted = (drawing: Drawing) => [...drawing.values()].sort((a, b) => (a.id < b.id ? -1 : 1));
/** The deletion of a part that is there */
function removed(drawing: Drawing, id: string, writer: string): DrawingEntry {
  const entry = removePart(drawing, id, writer);
  if (!entry) throw new Error('nothing to delete');
  return entry;
}

/** Repeatable random numbers from 0 to 1 */
function numbers(seed: number): () => number {
  let state = seed;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) | 0;
    return (state >>> 0) / 4294967296;
  };
}
function shuffled<T>(list: readonly T[], random: () => number): T[] {
  const next = [...list];
  for (let index = next.length - 1; index > 0; index -= 1) {
    const other = Math.floor(random() * (index + 1));
    [next[index], next[other]] = [next[other], next[index]];
  }
  return next;
}

describe('two Dungeon Masters on the same object', () => {
  const before = drawingOf(setPart(new Map(), barrel(1), ANNA));

  it.each([[ANNA, BEN], [BEN, ANNA]])('keeps it at its new place when one moves and one deletes it (%s moves)', (mover, remover) => {
    const move = setPart(before, barrel(1, { x: 9 }), mover);
    const deletion = removed(before, idOf(1), remover);
    for (const arrival of [[move, deletion], [deletion, move], [deletion, move, deletion]]) expect(partsOf(mergeEntries(before, arrival).drawing)).toEqual([barrel(1, { x: 9 })]);
  });

  it('shows both the same place when both move it', () => {
    const moves = [setPart(before, barrel(1, { x: 9 }), ANNA), setPart(before, barrel(1, { x: 2 }), BEN)];
    const seenByAnna = mergeEntries(mergeEntries(before, [moves[0]]).drawing, [moves[1]]).drawing;
    const seenByBen = mergeEntries(mergeEntries(before, [moves[1]]).drawing, [moves[0]]).drawing;
    expect(partsOf(seenByAnna)).toEqual(partsOf(seenByBen));
    expect(partsOf(seenByAnna)).toHaveLength(1);
  });

  it('stays deleted when both delete it, and when an old state arrives late', () => {
    const gone = mergeEntries(before, [removed(before, idOf(1), ANNA), removed(before, idOf(1), BEN)]).drawing;
    expect(partsOf(gone)).toEqual([]);
    expect(mergeEntries(gone, before.values())).toEqual({ drawing: gone, changed: [] });
  });

  it('comes back when the deletion is undone, also for the other one', () => {
    const deletion = removed(before, idOf(1), ANNA);
    const gone = mergeEntries(before, [deletion]).drawing;
    const undo = setPart(gone, barrel(1), ANNA);
    expect(partsOf(mergeEntries(before, [undo, deletion]).drawing)).toEqual([barrel(1)]);
  });

  it('lets a deletion after several own changes win (known limit)', () => {
    const own = mergeEntries(before, [setPart(before, barrel(1, { x: 5 }), ANNA)]).drawing;
    const deletion = removed(own, idOf(1), ANNA);
    expect(partsOf(mergeEntries(before, [setPart(before, barrel(1, { x: 9 }), BEN), deletion]).drawing)).toEqual([]);
  });

  it('merges a save that came second like the live channel', () => {
    // Anna and Ben draw without a connection, Ben saves first
    const byAnna = mergeEntries(before, [setPart(before, barrel(1, { x: 9 }), ANNA), setPart(before, barrel(2), ANNA)]).drawing;
    const byBen = mergeEntries(before, [removed(before, idOf(1), BEN), setPart(before, barrel(3), BEN)]).drawing;
    const saved = mergeEntries(byBen, byAnna.values()).drawing;
    expect(sorted(saved)).toEqual(sorted(mergeEntries(byAnna, byBen.values()).drawing));
    expect(partsOf(saved).map((part) => part.id).sort()).toEqual([idOf(1), idOf(2), idOf(3)]);
  });
});

describe('merging', () => {
  it('ends with the same drawing for every order, repetition and way of arrival', () => {
    for (let seed = 1; seed <= 300; seed += 1) {
      const random = numbers(seed);
      const writers = [ANNA, BEN, HELPER];
      const devices: Drawing[] = writers.map(() => new Map());
      const sent: DrawingEntry[] = [];
      for (let change = 0; change < 40; change += 1) {
        const who = Math.floor(random() * writers.length);
        const id = Math.floor(random() * 5);
        const entry = random() < 0.35 ? removePart(devices[who], idOf(id), writers[who]) : setPart(devices[who], barrel(id, { x: Math.floor(random() * 100) }), writers[who]);
        if (!entry) continue;
        sent.push(entry);
        devices[who] = mergeEntries(devices[who], [entry]).drawing;
        // Now and then one hears of what others did
        if (random() < 0.4) devices[who] = mergeEntries(devices[who], shuffled(sent, random).slice(0, 5)).drawing;
      }
      const ends = devices.map((device) => sorted(mergeEntries(device, shuffled([...sent, ...sent], random)).drawing));
      // Whole states instead of single changes, as when saving
      const whole = devices.reduce((all, device) => mergeEntries(all, device.values()).drawing, drawingOf(...sent));
      for (const end of ends) expect(end).toEqual(sorted(whole));
    }
  });

  it('picks one of two states also when they carry the same stamp', () => {
    const [one, two] = [setPart(new Map(), barrel(1, { x: 1 }), ANNA), setPart(new Map(), barrel(1, { x: 2 }), ANNA)];
    expect(replaces(one, two)).toBe(!replaces(two, one));
    expect(replaces(one, one)).toBe(false);
    // The order of the fields says nothing
    const turned: DrawingEntry = { part: one.part, writer: one.writer, step: one.step, id: one.id };
    expect([replaces(turned, one), replaces(one, turned)]).toEqual([false, false]);
  });

  it('names what changed and leaves the drawing alone when nothing did', () => {
    const drawing = drawingOf(setPart(new Map(), barrel(1), ANNA));
    const next = mergeEntries(drawing, [setPart(drawing, barrel(1, { x: 7 }), BEN), setPart(drawing, barrel(2), BEN)]);
    expect(next.changed).toEqual([idOf(1), idOf(2)]);
    expect(partsOf(drawing)).toEqual([barrel(1)]);
    expect(mergeEntries(next.drawing, drawing.values()).drawing).toBe(next.drawing);
  });

  it('has nothing to delete where nothing is', () => {
    const drawing = drawingOf(setPart(new Map(), barrel(1), ANNA));
    const gone = mergeEntries(drawing, [removed(drawing, idOf(1), ANNA)]).drawing;
    expect([removePart(gone, idOf(1), ANNA), removePart(gone, idOf(2), ANNA)]).toEqual([null, null]);
    expect([...withoutMarks(gone).keys()]).toEqual([]);
    expect(withoutMarks(drawing)).toEqual(drawing);
  });

  it('refuses parts past the limit, but never a change of a drawing that is past it', () => {
    const filled = (count: number): Drawing => new Map(Array.from({ length: count }, (_, index) => [idOf(index), setPart(new Map(), barrel(index), ANNA)]));
    const [full, past] = [filled(DRAWING_LIMITS.parts), filled(DRAWING_LIMITS.parts + 1)];
    expect([tooManyParts(full, past), tooManyParts(full, full), tooManyParts(past, past), tooManyParts(past, full)]).toEqual([true, false, false, false]);
  });
});

describe('entries from outside', () => {
  const entry = setPart(new Map(), barrel(1), ANNA);

  it('reads parts and marks of deleted ones', () => {
    const mark = { ...entry, step: 2, part: null };
    expect(parseEntries(JSON.parse(JSON.stringify([entry, { ...mark, id: idOf(2) }])))).toEqual([entry, { ...mark, id: idOf(2) }]);
  });

  it.each([{ step: 0 }, { step: 1.5 }, { step: STEP_MAX + 1 }, { writer: 'Anna' }, { writer: 'A'.repeat(16) }, { id: idOf(2) }, { part: undefined }, { part: {} }, { time: 5 }])('refuses an entry with %j', (change) => {
    expect(parseEntry({ ...entry, ...change })).toBeNull();
  });

  it('refuses a list that names a part twice, is no list or is too long', () => {
    expect([parseEntries([entry, entry]), parseEntries({}), parseEntries(null), parseEntries([null])]).toEqual([null, null, null, null]);
    expect(parseEntries(Array.from({ length: 2 * DRAWING_LIMITS.parts + 1 }))).toBeNull();
  });

  it('gives every open editor an id of its own', () => {
    const id = newWriter((bytes) => bytes.fill(10));
    expect(id).toBe('0a'.repeat(8));
    expect(isWriter(newWriter())).toBe(true);
    expect(newWriter()).not.toBe(newWriter());
  });

  it('never counts past the last step', () => {
    const last = drawingOf({ ...entry, step: STEP_MAX });
    expect(() => setPart(last, barrel(1), BEN)).toThrow(RangeError);
  });
});
