import { existsSync, readFileSync, statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MATERIAL_EDGES, MATERIALS, materialPicture } from '../materials';
import type { LinePart } from '../parts';
import { roughBlobs, waterBlobs } from '../rough';
import { boundsOf, gripsOf, moved, nearestWall, openingSpot, oval, pickAt, polygon, rectangle, reshaped, simplified, snapped, withOpening } from '../shapes';
import { idOf, room } from './examples';

const point = (x: number, y: number) => ({ x, y });

describe('drawing tools', () => {
  it('make a rectangle from any two corners, and nothing from a slip', () => {
    const shape = { shape: 'corners', corners: [point(1, 2), point(5, 2), point(5, 4), point(1, 4)] };
    expect([rectangle(point(1, 2), point(5, 4)), rectangle(point(5, 4), point(1, 2)), rectangle(point(5, 2), point(1, 4))]).toEqual([shape, shape, shape]);
    expect(rectangle(point(1, 2), point(5, 2.2))).toBeNull();
    expect(snapped(point(1.4, 2.6), 1)).toEqual(point(1, 3));
  });

  it('make circles as large as the longer side, and ovals', () => {
    expect(oval(point(10, 10), point(4, 13), true)).toEqual({ shape: 'oval', x: 7, y: 13, width: 6, height: 6, turn: 0 });
    expect(oval(point(10, 10), point(4, 13), false)).toEqual({ shape: 'oval', x: 7, y: 11.5, width: 6, height: 3, turn: 0 });
    expect(oval(point(1, 1), point(1, 1), true)).toBeNull();
  });

  it('set polygons clockwise, whichever way they were drawn', () => {
    const corners = [point(0, 0), point(4, 0), point(4, 4)];
    expect(polygon(corners)).toEqual({ shape: 'corners', corners });
    expect(polygon([...corners].reverse())).toEqual({ shape: 'corners', corners });
    expect(polygon([...corners, point(4, 4)])).toEqual({ shape: 'corners', corners });
    expect(polygon([point(0, 0), point(2, 0), point(4, 0)])).toBeNull();
  });

  it('keep the corners of a way and leave out what lies between them', () => {
    const way = [...Array.from({ length: 50 }, (_, index) => point(index / 10, 0)), ...Array.from({ length: 50 }, (_, index) => point(5, index / 10))];
    expect(simplified(way, 0.01, 1000)).toEqual([point(0, 0), point(5, 0), point(5, 4.9)]);
    const wild = Array.from({ length: 500 }, (_, index) => point(index, (index * 7919) % 13));
    expect(simplified(wild, 0.01, 60).length).toBeLessThanOrEqual(60);
  });

  it('put doors whole into the wall someone points at', () => {
    const hit = nearestWall([room(1)], point(12.2, 5.1), 0.5);
    expect(hit).toMatchObject({ wall: 0, room: { id: idOf(1) } });
    expect(hit && openingSpot(hit, 1, 0.5)).toBe(0.5);
    const corner = nearestWall([room(1)], point(10.05, 4.9), 0.5);
    expect(corner && openingSpot(corner, 1, 0.5)).toBeCloseTo(0.66 / 4);
    expect(corner && openingSpot(corner, 4, null)).toBeNull();
    expect(nearestWall([room(1)], point(12, 6.5), 0.5)).toBeNull();
    const door = (id: number, at: number) => ({ id: idOf(id), kind: 'door' as const, wall: 0, at, width: 1 });
    const both = withOpening(withOpening(room(1), door(11, 0.2)), door(12, 0.7));
    expect(both.openings).toHaveLength(2);
    expect(withOpening(both, door(13, 0.25)).openings.map(({ id }) => id)).toEqual([idOf(12), idOf(13)]);
  });

  it('pull rooms into another shape and keep their doors on the wall', () => {
    const door = (id: number, wall: number, at: number) => ({ id: idOf(id), kind: 'door' as const, wall, at, width: 1 });
    const hall = room(1, { openings: [door(11, 0, 0.5), door(12, 1, 0.5)] });
    const grips = gripsOf(hall, 0.02);
    expect(grips).toHaveLength(8);
    const [right] = grips.filter((grip) => 'across' in grip && grip.across === 1 && grip.down === 0);
    // The other way of a side grip counts nothing
    expect(reshaped(hall, right, point(18, 99))).toMatchObject({ outline: rectangle(point(10, 5), point(18, 8)), openings: [{ at: 0.5 }, { at: 0.5 }] });
    const small = reshaped(hall, right, point(11, 5));
    expect(small?.kind === 'room' && small.openings.map(({ id }) => id)).toEqual([idOf(12)]);
    expect(reshaped(hall, right, point(8, 5))).toBeNull();
    expect(gripsOf({ ...hall, locked: true }, 0.02)).toEqual([]);
  });

  it('keep circles round at their corners, and polygons from turning inside out', () => {
    const tower = room(1, { outline: { shape: 'oval', x: 5, y: 5, width: 4, height: 4, turn: 0 } });
    const pull = (across: number, down: number) => gripsOf(tower, 0.02).filter((grip) => 'across' in grip && grip.across === across && grip.down === down)[0];
    expect(reshaped(tower, pull(-1, -1), point(1, 2))).toMatchObject({ outline: { x: 4, y: 4, width: 6, height: 6 } });
    expect(reshaped(tower, pull(1, 0), point(9, 0))).toMatchObject({ outline: { x: 6, y: 5, width: 6, height: 4 } });
    const wedge = room(2, { outline: { shape: 'corners', corners: [point(0, 0), point(4, 0), point(4, 4)] } });
    expect(gripsOf(wedge, 0.02)).toHaveLength(3);
    expect(reshaped(wedge, gripsOf(wedge, 0.02)[1], point(6, 0))).toMatchObject({ outline: { corners: [point(0, 0), point(6, 0), point(4, 4)] } });
    expect(reshaped(wedge, gripsOf(wedge, 0.02)[1], point(0, 4))).toBeNull();
  });

  it('pick what lies uppermost, doors first', () => {
    const path: LinePart = { id: idOf(3), kind: 'line', order: 9, line: 'path', material: 'earth@1', points: [point(0, 6), point(20, 6)], width: 1 };
    const parts = [room(1, { openings: [{ id: idOf(11), kind: 'door', wall: 0, at: 0.5, width: 1 }] }), path];
    expect(pickAt(parts, point(12, 5.2), 0.1)).toEqual({ id: idOf(1), opening: idOf(11) });
    expect(pickAt(parts, point(12, 6), 0.1)).toEqual({ id: idOf(1) });
    expect(pickAt(parts, point(2, 6.3), 0.1)).toEqual({ id: idOf(3) });
    expect(pickAt(parts, point(2, 9), 0.1)).toBeNull();
  });

  it('move a part with everything that belongs to it', () => {
    expect(moved(room(1), 1, -1).outline).toMatchObject({ corners: [point(11, 4), point(15, 4), point(15, 7), point(11, 7)] });
    const { left, right } = boundsOf(room(1));
    expect([left < 10, right > 14]).toEqual([true, true]);
  });

  it('keep the lumps of a stroke inside its width, the same every time', () => {
    const way = [point(0, 0), point(6, 2), point(9, -3)];
    const blobs = roughBlobs(way, 0.8);
    expect(roughBlobs(way, 0.8)).toEqual(blobs);
    expect(roughBlobs([point(3, 3)], 0.8).every(({ x, y, radius }) => Math.hypot(x - 3, y - 3) + radius <= 0.801)).toBe(true);
    expect(blobs.every(({ y, radius }) => y - radius >= -3.81 && y + radius <= 2.81)).toBe(true);
    expect(roughBlobs([point(0, 0), point(5000, 0)], 0.1).length).toBeLessThan(7000);
  });

  it('of water swell softly, without gaps and never past its width', () => {
    const blobs = waterBlobs([point(0, 0), point(6, 2), point(9, -3)], 1.5);
    expect(blobs.every(({ radius }) => radius <= 1.5 && radius >= 1)).toBe(true);
    expect(blobs.slice(1).every((blob, index) => Math.abs(blob.radius - blobs[index].radius) < 0.2 && Math.hypot(blob.x - blobs[index].x, blob.y - blobs[index].y) < 0.2)).toBe(true);
    expect(waterBlobs([point(0, 0), point(5000, 0)], 0.1).length).toBeLessThan(7000);
  });
});

describe('materials', () => {
  it('stand in the same order as their origins and small pictures, and have their files', () => {
    const origins = JSON.parse(readFileSync('scripts/maps/materials.json', 'utf8')) as unknown;
    expect(JSON.stringify(origins).match(/"[a-z-]+@\d+"/g)?.map((id) => id.slice(1, -1))).toEqual(MATERIALS.map(({ id }) => id));
    for (const { id } of MATERIALS) {
      for (const edge of MATERIAL_EDGES) expect(existsSync(`public${materialPicture(id, edge)}`), id).toBe(true);
      expect(statSync(`public${materialPicture(id, 512)}`).size).toBeLessThanOrEqual(112_640);
    }
  });
});
