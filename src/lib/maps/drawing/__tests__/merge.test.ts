import { describe, expect, it } from 'vitest';
import { isWriter, joinEntries, MARKS_MAX, mergeEntries, newWriter, parseEntries, parseEntry, partsOf, removePart, setPart, setSecret, STEP_MAX, tooManyParts, withoutMarks, type Drawing, type DrawingEntry } from '../merge';
import { DRAWING_LIMITS, type RoomPart } from '../parts';
import { barrel, idOf, room } from './examples';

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

describe('what is secret', () => {
  const door = (id: number, change = {}): RoomPart['openings'][number] => ({ id: idOf(id), kind: 'door', wall: 0, at: 0.5, width: 1, ...change });
  const before = drawingOf(setPart(new Map(), room(1, { openings: [door(2)] }), ANNA));
  const both = (one: DrawingEntry, two: DrawingEntry) => {
    const [first, second] = [[one, two], [two, one]].map((arrival) => mergeEntries(before, arrival).drawing);
    expect(first).toEqual(second);
    return partsOf(first)[0];
  };

  /** Hiding or showing that changes something */
  function secret(drawing: Drawing, of: string, on: boolean, writer: string): DrawingEntry {
    const entry = setSecret(drawing, idOf(1), of, on, writer);
    if (!entry) throw new Error('nothing to change');
    return entry;
  }
  const after = (drawing: Drawing, ...entries: DrawingEntry[]) => mergeEntries(drawing, entries).drawing;

  it.each([[ANNA, BEN], [BEN, ANNA]])('stays secret when one hides a room or its door and one changes it (%s hides)', (hider, mover) => {
    const change = setPart(before, room(1, { name: 'Vault', openings: [door(2, { at: 0.2 })] }), mover);
    expect(both(secret(before, idOf(1), true, hider), change)).toEqual(room(1, { name: 'Vault', secret: true, openings: [door(2, { at: 0.2 })] }));
    expect(both(secret(before, idOf(2), true, hider), change)).toEqual(room(1, { name: 'Vault', openings: [door(2, { at: 0.2, secret: true })] }));
  });

  it.each([[ANNA, BEN], [BEN, ANNA]])('stays secret when one hides it and another hides and shows it again meanwhile (%s shows)', (shower, hider) => {
    const hidden = after(before, secret(before, idOf(1), true, shower));
    const shown = secret(hidden, idOf(1), false, shower);
    expect(shown.part?.secret).toBeUndefined();
    expect(both(shown, secret(before, idOf(1), true, hider))).toMatchObject({ secret: true });
    // Whoever has seen both can show it
    const all = after(before, shown, secret(before, idOf(1), true, hider));
    expect(partsOf(after(all, secret(all, idOf(1), false, shower)))).toEqual([room(1, { openings: [door(2)] })]);
  });

  it('stays secret when one hides it anew while another shows it', () => {
    const hidden = after(before, secret(before, idOf(1), true, ANNA));
    const shownByBen = secret(hidden, idOf(1), false, BEN);
    const shownByAnna = after(hidden, secret(hidden, idOf(1), false, ANNA));
    const again = secret(shownByAnna, idOf(1), true, ANNA);
    expect(joinEntries(shownByBen, again)).toEqual(joinEntries(again, shownByBen));
    expect(joinEntries(shownByBen, again).part?.secret).toBe(true);
  });

  it('is never changed by a part that carries an old mark', () => {
    const hidden = after(before, secret(before, idOf(1), true, ANNA), secret(before, idOf(2), true, ANNA));
    const old = setPart(hidden, room(1, { name: 'Vault', openings: [door(2)] }), BEN);
    expect(old.part).toEqual(room(1, { name: 'Vault', secret: true, openings: [door(2, { secret: true })] }));
    expect(setPart(before, room(1, { secret: true, openings: [door(2, { secret: true })] }), BEN).part).toEqual(room(1, { openings: [door(2)] }));
    // What is new may start secret
    expect(setPart(before, room(1, { openings: [door(2), door(3, { secret: true })] }), BEN).part).toEqual(room(1, { openings: [door(2), door(3, { secret: true })] }));
    expect(setPart(new Map(), barrel(1, { secret: true }), BEN).part).toEqual(barrel(1, { secret: true }));
  });

  it('survives deleting and undoing, also of a door alone', () => {
    const hidden = after(before, secret(before, idOf(1), true, ANNA), secret(before, idOf(2), true, ANNA));
    const back = room(1, { secret: true, openings: [door(2, { secret: true })] });
    const gone = after(hidden, removed(hidden, idOf(1), BEN));
    expect(partsOf(after(gone, setPart(gone, room(1, { openings: [door(2)] }), BEN)))).toEqual([back]);
    const without = after(hidden, setPart(hidden, room(1), BEN));
    expect(partsOf(after(hidden, setPart(without, back, BEN)))).toEqual([back]);
  });

  it('leaves the counter of the part alone, and changes nothing without a change', () => {
    const entry = secret(before, idOf(1), true, BEN);
    expect(entry).toMatchObject({ step: 1, writer: ANNA, secrets: [{ of: idOf(1), by: [{ writer: BEN, hidden: 1, shown: 0 }] }] });
    expect(mergeEntries(before, [setPart(before, room(1, { openings: [door(2)] }), BEN)]).changed).toEqual([]);
    expect([setSecret(before, idOf(1), idOf(1), false, BEN), setSecret(before, idOf(1), idOf(9), true, BEN), setSecret(before, idOf(9), idOf(9), true, BEN)]).toEqual([null, null, null]);
    expect(parseEntry(JSON.parse(JSON.stringify(entry)))).toEqual(entry);
  });

  it('forgets on clearing what is not secret any more, and keeps what is', () => {
    const hidden = after(before, secret(before, idOf(1), true, ANNA), secret(before, idOf(2), true, ANNA));
    const cleared = withoutMarks(after(hidden, secret(hidden, idOf(1), false, BEN)));
    expect(cleared.get(idOf(1))?.secrets).toEqual([{ of: idOf(2), by: [{ writer: ANNA, hidden: 1, shown: 0 }] }]);
    expect(partsOf(cleared)).toEqual([room(1, { openings: [door(2, { secret: true })] })]);
  });

  it('refuses more marks than a room can keep', () => {
    let drawing = before;
    const hide = (from: number) => {
      const entry = setPart(drawing, room(1, { openings: Array.from({ length: 50 }, (_, index) => door(from + index, { secret: true })) }), ANNA);
      drawing = mergeEntries(drawing, [entry]).drawing;
    };
    for (let from = 100; from < 100 + MARKS_MAX; from += 50) hide(from);
    expect(() => hide(1000)).toThrow(RangeError);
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
        const chosen = random();
        const entry = chosen < 0.3 ? removePart(devices[who], idOf(id), writers[who]) : chosen < 0.5 ? setSecret(devices[who], idOf(id), idOf(id), random() < 0.5, writers[who]) : setPart(devices[who], barrel(id, { x: Math.floor(random() * 100), ...(random() < 0.4 ? { secret: true } : {}) }), writers[who]);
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
    expect(joinEntries(one, two)).toEqual(joinEntries(two, one));
    expect(joinEntries(one, one)).toBe(one);
    // The order of the fields says nothing
    const turned: DrawingEntry = { part: one.part, writer: one.writer, step: one.step, id: one.id };
    expect([joinEntries(turned, one), joinEntries(one, turned)]).toEqual([turned, one]);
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

  it.each([{ step: 0 }, { step: 1.5 }, { step: STEP_MAX + 1 }, { writer: 'Anna' }, { writer: 'A'.repeat(16) }, { id: idOf(2) }, { part: undefined }, { part: {} }, { time: 5 }, { secrets: [] }, { secrets: [{ of: idOf(1), by: [] }] }, { secrets: [{ of: idOf(1), by: [{ writer: ANNA, hidden: 0, shown: 0 }] }] }, { secrets: [{ of: idOf(1), by: [{ writer: ANNA, hidden: 1, shown: 2 }] }] }, { secrets: [{ of: idOf(1), by: [{ writer: ANNA, hidden: 2, shown: 2 }, { writer: ANNA, hidden: 1, shown: 1 }] }] }, { secrets: [{ of: idOf(1), by: [{ writer: ANNA, hidden: 1, shown: 0 }] }] }, { part: barrel(1, { secret: true }) }])('refuses an entry with %j', (change) => {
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

  it('rounds and checks parts of our own like received ones', () => {
    expect(setPart(new Map(), barrel(1, { x: 1.23456 }), ANNA).part).toEqual(barrel(1, { x: 1.235 }));
    expect(() => setPart(new Map(), barrel(1, { x: Number.NaN }), ANNA)).toThrow(TypeError);
  });

  it('never counts past the last step', () => {
    const last = drawingOf({ ...entry, step: STEP_MAX });
    expect(() => setPart(last, barrel(1, { x: 1 }), BEN)).toThrow(RangeError);
  });
});
