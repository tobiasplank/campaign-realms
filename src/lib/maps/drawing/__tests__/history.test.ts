import { describe, expect, it } from 'vitest';
import { NO_HISTORY, noted, turned, type History } from '../history';
import { mergeEntries, removePart, setPart, setSecret, type Drawing, type DrawingEntry } from '../merge';
import { idOf, room } from './examples';

const [ME, OTHER] = ['a'.repeat(16), 'b'.repeat(16)];

function hand() {
  let drawing: Drawing = new Map();
  let history: History = NO_HISTORY;
  const take = (entries: readonly DrawingEntry[]) => (drawing = mergeEntries(drawing, entries).drawing);
  const turn = (way: 'undo' | 'redo') => {
    const next = turned(history, way, drawing, ME);
    if (!next) return false;
    history = next.history;
    take(next.entries);
    return true;
  };
  return {
    step: (...entries: (DrawingEntry | null)[]) => {
      const real = entries.filter((entry) => entry !== null);
      history = noted(history, drawing, real);
      take(real);
    },
    others: (entry: DrawingEntry | null) => entry && take([entry]),
    undo: () => turn('undo'),
    redo: () => turn('redo'),
    now: () => drawing,
    part: () => drawing.get(idOf(1))?.part ?? null,
  };
}

describe('undo in a drawing', () => {
  it('goes back and forward through adding, changing and deleting', () => {
    const { step, undo, redo, now, part } = hand();
    step(setPart(now(), room(1), ME));
    step(setPart(now(), room(1, { name: 'Hall' }), ME));
    step(removePart(now(), idOf(1), ME));
    expect(part()).toBeNull();
    undo();
    expect(part()).toEqual(room(1, { name: 'Hall' }));
    undo();
    expect(part()).toEqual(room(1));
    undo();
    expect(part()).toBeNull();
    expect(undo()).toBe(false);
    for (const name of ['Cellar', 'Hall']) {
      redo();
      expect(part()).toMatchObject({ name });
    }
    // The counter never goes back, so every device takes it over
    expect(now().get(idOf(1))?.step).toBe(8);
    step(setPart(now(), room(1, { name: 'Vault' }), ME));
    expect(redo()).toBe(false);
  });

  it('leaves alone what somebody else changed since', () => {
    const { step, others, undo, now, part } = hand();
    step(setPart(now(), room(1), ME));
    others(setPart(now(), room(1, { name: 'Vault' }), OTHER));
    expect(undo()).toBe(true);
    expect(part()).toEqual(room(1, { name: 'Vault' }));
  });

  it('takes back only the fields of its own steps when somebody else changed others between them', () => {
    const { step, others, undo, redo, now, part } = hand();
    others(setPart(now(), room(1), OTHER));
    step(setPart(now(), room(1, { name: 'Hall' }), ME));
    others(setPart(now(), room(1, { name: 'Hall', floor: 'marble@1' }), OTHER));
    step(setPart(now(), room(1, { name: 'Hall', floor: 'marble@1', decay: 50 }), ME));
    undo();
    expect(part()).toEqual(room(1, { name: 'Hall', floor: 'marble@1' }));
    undo();
    expect(part()).toEqual(room(1, { floor: 'marble@1' }));
    redo();
    others(setPart(now(), room(1, { name: 'Vault', floor: 'marble@1' }), OTHER));
    redo();
    expect(part()).toEqual(room(1, { name: 'Vault', floor: 'marble@1', decay: 50 }));
    // The name isn't the one the step gave it any more
    undo();
    undo();
    expect(part()).toEqual(room(1, { name: 'Vault', floor: 'marble@1' }));
  });

  it('takes back its own door and leaves the one of somebody else', () => {
    const { step, others, undo, redo, now, part } = hand();
    const [mine, other] = [51, 52].map((id, wall) => ({ id: idOf(id), kind: 'door' as const, wall, at: 0.5, width: 1 }));
    others(setPart(now(), room(1), OTHER));
    step(setPart(now(), room(1, { openings: [mine] }), ME));
    others(setPart(now(), room(1, { openings: [mine, other] }), OTHER));
    undo();
    expect(part()).toEqual(room(1, { openings: [other] }));
    redo();
    expect(part()).toEqual(room(1, { openings: [other, mine] }));
  });

  it('does not delete a part somebody else changed, nor bring back one they deleted', () => {
    const { step, others, undo, now, part } = hand();
    others(setPart(now(), room(1), OTHER));
    step(setPart(now(), room(1, { name: 'Hall' }), ME));
    others(removePart(now(), idOf(1), OTHER));
    undo();
    expect(part()).toBeNull();
  });

  it('keeps hidden what somebody else hid, and takes back its own hiding', () => {
    const { step, others, undo, redo, now, part } = hand();
    step(setPart(now(), room(1), ME));
    step(setPart(now(), room(1, { name: 'Hall' }), ME));
    others(setSecret(now(), idOf(1), idOf(1), true, OTHER));
    undo();
    expect(part()).toEqual(room(1, { secret: true }));
    step(setSecret(now(), idOf(1), idOf(1), false, ME));
    undo();
    expect(part()?.secret).toBe(true);
    redo();
    expect(part()?.secret).toBeUndefined();
  });
});
