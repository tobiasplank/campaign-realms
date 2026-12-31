import { describe, expect, it } from 'vitest';
import { mergedPart } from '../fields';
import type { RoomOpening, StrokePart } from '../parts';
import { barrel, EVERY_KIND, idOf, room } from './examples';

const door = (number: number, change: Partial<RoomOpening> = {}): RoomOpening => ({ id: idOf(number), kind: 'door', wall: 0, at: 0.5, width: 1, ...change });

describe('two changes of one part', () => {
  it('takes from each what the other left alone, and leaves a part nobody changed', () => {
    for (const part of EVERY_KIND) expect(mergedPart(part, part, part, 'ours')).toEqual(part);
    expect(mergedPart(room(1), room(1, { name: 'Hall' }), room(1, { decay: 40, locked: true }), 'theirs')).toEqual(room(1, { name: 'Hall', decay: 40, locked: true }));
    expect(mergedPart(room(1, { locked: true }), room(1), room(1, { locked: true, decay: 40 }), 'theirs')).toEqual(room(1, { decay: 40 }));
  });

  it('gives a field both changed to the one that wins', () => {
    const [ours, theirs] = [room(1, { name: 'Hall', decay: 10 }), room(1, { name: 'Vault' })];
    expect(mergedPart(room(1), ours, theirs, 'ours')).toMatchObject({ name: 'Hall', decay: 10 });
    expect(mergedPart(room(1), ours, theirs, 'theirs')).toMatchObject({ name: 'Vault', decay: 10 });
  });

  it('never moves a thing halfway, but turns it as well', () => {
    expect(mergedPart(barrel(1), barrel(1, { x: 9 }), barrel(1, { y: 9, turn: 45 }), 'ours')).toMatchObject({ x: 9, y: 3, turn: 45 });
  });

  it('never separates what was rubbed out from where it lies', () => {
    const stroke: StrokePart = { id: idOf(1), kind: 'stroke', order: 0, material: 'grass@1', points: [{ x: 1, y: 1 }, { x: 5, y: 1 }], width: 1, opacity: 100, soft: 0 };
    const moved = { ...stroke, points: stroke.points.map(({ x, y }) => ({ x, y: y + 5 })) };
    const rubbed = { ...stroke, soft: 20, cuts: [{ points: [{ x: 3, y: 1 }], width: 1, soft: 0 }] };
    expect(mergedPart(stroke, moved, rubbed, 'theirs')).toEqual(rubbed);
    expect(mergedPart(stroke, moved, rubbed, 'ours')).toEqual({ ...moved, soft: 20 });
  });

  it('puts the doors of both together', () => {
    const base = room(1, { openings: [door(51), door(52, { wall: 1 }), door(53, { wall: 2 })] });
    const ours = room(1, { openings: [door(51, { kind: 'gate' }), door(53, { wall: 2 }), door(54, { wall: 3 })] });
    const theirs = room(1, { openings: [door(51, { at: 0.3 }), door(52, { wall: 1 }), door(55, { wall: 3, at: 0.3 })] });
    expect(mergedPart(base, ours, theirs, 'theirs')).toEqual(room(1, { openings: [door(51, { kind: 'gate', at: 0.3 }), door(55, { wall: 3, at: 0.3 }), door(54, { wall: 3 })] }));
    // Removed by one and changed by the other
    const [gone, changed] = [room(1), room(1, { openings: [door(51, { kind: 'window' })] })];
    const one = room(1, { openings: [door(51)] });
    expect(mergedPart(one, gone, changed, 'theirs')).toEqual(changed);
    expect(mergedPart(one, gone, changed, 'ours')).toEqual(gone);
  });

  it('fits a door into a wall somebody made shorter meanwhile', () => {
    const outline = { shape: 'corners' as const, corners: [{ x: 10, y: 5 }, { x: 12, y: 5 }, { x: 12, y: 8 }, { x: 10, y: 8 }] };
    const merged = mergedPart(room(1), room(1, { outline }), room(1, { openings: [door(51, { at: 0.125 })] }), 'ours');
    expect(merged?.kind === 'room' && merged.openings.map(({ at }) => at)).toEqual([0.33]);
  });

  it('leaves hiding to its own counters', () => {
    expect(mergedPart(room(1), room(1, { name: 'Hall' }), room(1, { secret: true }), 'ours')).toEqual(room(1, { name: 'Hall', secret: true }));
    expect(mergedPart(room(1, { secret: true }), room(1, { secret: true, name: 'Hall' }), room(1), 'ours')).toEqual(room(1, { name: 'Hall' }));
  });
});
