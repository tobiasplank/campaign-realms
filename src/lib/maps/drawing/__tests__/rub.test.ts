import { describe, expect, it } from 'vitest';
import { DRAWING_LIMITS, parsePart, type AreaPart, type Cut, type StrokePart } from '../parts';
import { rubOut } from '../rub';
import { idOf } from './examples';

const stroke: StrokePart = { id: idOf(1), kind: 'stroke', order: 0, material: 'dirt@1', points: [{ x: 0, y: 0 }, { x: 10, y: 0 }], width: 1, opacity: 100, soft: 0 };
const area: AreaPart = { id: idOf(2), kind: 'area', order: 0, material: 'grass@1', outline: { shape: 'oval', x: 0, y: 0, width: 20, height: 20, turn: 0 }, soft: 0 };
const cut = (width: number, ...points: [number, number][]): Cut => ({ points: points.map(([x, y]) => ({ x, y })), width, soft: 0 });

describe('rubbing out', () => {
  it('stays with the stroke or area it went over', () => {
    const across = cut(1, [5, -3], [5, 3]);
    expect(rubOut(stroke, across)).toEqual({ ...stroke, cuts: [across] });
    expect(rubOut({ ...stroke, cuts: [across] }, cut(1, [2, 0]))).toEqual({ ...stroke, cuts: [across, cut(1, [2, 0])] });
    expect(rubOut(area, cut(1, [0, 0]))).toEqual({ ...area, cuts: [cut(1, [0, 0])] });
    expect(parsePart(rubOut(area, across))).toEqual({ ...area, cuts: [across] });
  });

  it('leaves alone what it did not touch', () => {
    expect(rubOut(stroke, cut(1, [0, 1.1], [10, 1.1]))).toBe(stroke);
    expect(rubOut(stroke, cut(1, [0, 0.9]))).not.toBe(stroke);
    expect(rubOut(area, cut(1, [10.6, 0]))).toBe(area);
    expect(rubOut(area, cut(1, [10.4, 0]))).not.toBe(area);
  });

  it('leaves nothing of a stroke that lies under it as a whole', () => {
    expect(rubOut(stroke, cut(1, [0, 0], [10, 0]))).toBeNull();
    expect(rubOut(stroke, cut(3, [-1, 1], [11, 1]))).toBeNull();
    // A soft or shorter eraser leaves something
    expect(rubOut(stroke, { ...cut(1, [0, 0], [10, 0]), soft: 10 })).toHaveProperty('cuts');
    expect(rubOut(stroke, cut(1, [0, 0], [9.9, 0]))).toHaveProperty('cuts');
  });

  it('says when a part can keep no more', () => {
    const cuts = Array.from({ length: DRAWING_LIMITS.cuts }, () => cut(0.1, [5, 0]));
    expect(rubOut({ ...stroke, cuts }, cut(0.1, [5, 0]))).toBe('full');
    expect(rubOut(stroke, cut(0.1, ...Array.from({ length: DRAWING_LIMITS.cutPoints + 1 }, (): [number, number] => [5, 0])))).toBe('full');
  });
});
