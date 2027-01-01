import { describe, expect, it } from 'vitest';
import { mergeEntries, newWriter, setPart, type Drawing } from '../merge';
import type { CellPoint } from '../outline';
import { DRAWING_LIMITS, type DrawingPart } from '../parts';
import { DrawingFullError, fullness, NO_PIECES, packChanges, PIECE_BYTES_MAX, PIECES_MAX, roomLeft, unpackPiece, type Pieces } from '../pieces';
import { barrel, EVERY_KIND, idOf, room } from './examples';

const WRITER = 'a'.repeat(16);
/** Repeatable random numbers from 0 to 1 */
function numbers(seed: number): () => number {
  let state = seed;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) | 0;
    return (state >>> 0) / 4294967296;
  };
}
const drawn = (parts: readonly DrawingPart[]): Drawing => new Map(parts.map((part) => [part.id, setPart(new Map(), part, WRITER)]));
const packAll = (drawing: Drawing) => packChanges(drawing, NO_PIECES, drawing.keys());
async function read(contents: Iterable<Uint8Array>): Promise<Drawing> {
  let drawing: Drawing = new Map();
  for (const content of contents) drawing = mergeEntries(drawing, (await unpackPiece(content))?.entries ?? []).drawing;
  return drawing;
}

/** A hand on a tablet: every point near the one before */
function way(random: () => number, count: number): CellPoint[] {
  let [x, y, turn] = [random() * 200, random() * 200, random() * 6.28];
  return Array.from({ length: count }, () => {
    turn += random() - 0.5;
    x += Math.cos(turn) * 0.4;
    y += Math.sin(turn) * 0.4;
    return { x, y };
  });
}

/** As many parts as a drawing may have, with random ids: a town with streets, houses, trees and painted ground */
function denseMap(points: number): DrawingPart[] {
  const random = numbers(7);
  const id = () => crypto.randomUUID();
  const spot = () => ({ x: random() * 200, y: random() * 200 });
  return Array.from({ length: DRAWING_LIMITS.parts }, (_, index): DrawingPart => {
    const kind = index % 20;
    if (kind < 3) return { id: id(), kind: 'stroke', order: index, material: 'grass@1', points: way(random, points), width: random() * 4 + 0.1, opacity: 90, soft: 30, ...(kind === 0 ? { cuts: [{ points: way(random, points / 4), width: 1, soft: 10 }] } : {}) };
    if (kind === 3) return { id: id(), kind: 'line', order: index, line: 'road', material: 'gravel@1', points: way(random, points), width: 1 };
    if (kind < 6) {
      const { x, y } = spot();
      return room(1, { id: id(), order: index, name: `House ${index}`, outline: { shape: 'corners', corners: [{ x, y }, { x: x + 4, y }, { x: x + 4, y: y + 3 }, { x, y: y + 3 }] }, openings: [{ id: id(), kind: 'door', wall: 0, at: random(), width: 1, ...(kind === 5 ? { secret: true } : {}) }] });
    }
    if (kind === 6) return { id: id(), kind: 'label', order: index, text: `Street ${index}`, ...spot(), size: 1, turn: random() * 360 };
    return barrel(1, { id: id(), order: index, ...spot(), turn: random() * 360 });
  });
}

/** `EVERY_KIND` as the version online on 2026-12-26 packed it, before the packing moved to `lib/crypto/packing.ts` */
const PACKED_BEFORE = 'vVVNk6IwEP0vfY5TQWDGyWmq9rL7G7Y8BGg1a0yoThDdKf77VsKHumXNysHlgDSSl36vH49POIJIGKDxpNCB+PkJqgIBfDgW8ZSF02oshyMBBs5jHQFaUh4JBMi/DmBQS/Ig5gFbqgJcymCvTFjnPNk9AoOD9EhKahCwJencR3i8tsr4vv1T7OcMYtmtGbSq8ruIY2tZKn8G8c4ZOLvxIDLedezxvpbPIry8EM7+RfiI+gvGLFaL9CWPN1ZXEiRXEiR80oAzKJsB6BaTR4j0CoIH2H7ZknfrWeKlzxIvvYiXTOJJQnkr3UbSYeGs0h9R7cZrZTDs43ayRhBgj1IDC8R77fKJ9orBDtV25+N4fEMGRMq7UYpknouyZwmRXYTgkxCRJet/BJA6It3q0obLO47qp88HR73H6v3KC8tZpPNHSTssCYcu7OYh8DQ4oDjHJV9B71RVoYkduJ1tTWC3DozmCp3fCL0l29QPLcxDF9qWe6xAeGqQgVThrUaDJD1WMI2NrD0AAyMPYWzfUGtJ921bWjJIDth0NUZCP8F8mGCS3StXY8nHvOgYtFLrGEDW4CIU0R4bbS3FDYtCY/wz3q+wlOeohK3RKLOd9RWJwxtIV2GDcfuUgfRD5FwSrLdHr97MAHp9ogUj+P+04Ou9d90Wv7D0wEA6F0SCVhlcFJJo+GacYoCdo7jXkT6mWyz6fOMMDorI0sWrN9rPUf7tWYn3djfxZIEhyD2eggbfJRW2oZ59GtlnDJz6jSCSl+WU5/m8FF89i9PqHqdayzLEuLEV/ngMKOc3lLtu3f0B';

describe('pieces of a drawing', () => {
  it('open as they were stored before the packing moved', async () => {
    expect(await read([new Uint8Array(Buffer.from(PACKED_BEFORE, 'base64'))])).toEqual(drawn(EVERY_KIND));
  });

  it('give the same drawing again', async () => {
    const drawing = drawn(EVERY_KIND);
    const { pieces, contents } = await packAll(drawing);
    expect(contents.size).toBe(1);
    expect(await read(contents.values())).toEqual(drawing);
    expect(roomLeft(pieces)).toBe('room');
  });

  it('holds a very dense map: every part a drawing may have, a fifth of them drawn by hand', async () => {
    const drawing = drawn(denseMap(60));
    const { pieces, contents } = await packAll(drawing);
    expect(await read(contents.values())).toEqual(drawing);
    expect(contents.size).toBeLessThanOrEqual(PIECES_MAX);
    expect(Math.max(...[...contents.values()].map((content) => content.length))).toBeLessThanOrEqual(PIECE_BYTES_MAX);
    expect(fullness(pieces)).toBeLessThan(0.75);
  }, 60_000);

  it('refuses what is too large before anything is sent', async () => {
    await expect(packAll(drawn(denseMap(400)))).rejects.toThrow(DrawingFullError);
  }, 60_000);

  it('store a change alone', async () => {
    const drawing = drawn(denseMap(4));
    const { pieces } = await packAll(drawing);
    const [part] = [...drawing.values()].flatMap((entry) => (entry.part?.kind === 'object' ? [entry.part] : []));
    const { drawing: next, changed } = mergeEntries(drawing, [setPart(drawing, { ...part, x: 1 }, newWriter()), setPart(drawing, barrel(5), WRITER)]);
    const saved = await packChanges(next, pieces, changed);
    expect(saved.contents.size).toBeLessThanOrEqual(2);
    expect([...saved.pieces.slotOf].filter(([id, slot]) => pieces.slotOf.get(id) !== slot).map(([id]) => id)).toEqual([idOf(5)]);
    // The state before is untouched, for a save that fails
    expect(pieces.slotOf.has(idOf(5))).toBe(false);
  }, 60_000);

  it('give parts away when one grows too large, and lose none', async () => {
    const random = numbers(3);
    const strokes = (count: number) => Array.from({ length: 30 }, (_, index): DrawingPart => ({ id: idOf(index), kind: 'stroke', order: 0, material: 'grass@1', points: way(random, count), width: 1, opacity: 100, soft: 0 }));
    const small = drawn(strokes(10));
    const { pieces } = await packAll(small);
    expect(new Set(pieces.slotOf.values()).size).toBe(1);
    const large = drawn(strokes(900));
    const grown = await packChanges(large, pieces, large.keys());
    expect(grown.contents.size).toBeGreaterThan(1);
    expect(await read(grown.contents.values())).toEqual(large);
  });

  it('says in time that the room ends', () => {
    const at = (share: number): Pieces => ({ slotOf: new Map(), sizes: new Map(Array.from({ length: PIECES_MAX }, (_, slot) => [slot, share * PIECE_BYTES_MAX])) });
    expect([0, 0.74, 0.76, 0.91, 1].map((share) => roomLeft(at(share)))).toEqual(['room', 'room', 'tight', 'full', 'full']);
  });

  it('refuses broken pieces and those that blow up', async () => {
    const { contents } = await packAll(drawn(EVERY_KIND));
    const [content] = contents.values();
    expect(await unpackPiece(content.subarray(0, content.length - 5))).toBeNull();
    expect(await unpackPiece(new Uint8Array(40))).toBeNull();
    const deflated = async (text: string) => new Uint8Array(await new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer());
    expect(await unpackPiece(await deflated('{"v":1,"entries":[]}'))).toEqual({ settings: null, entries: [], stamps: new Map() });
    for (const text of ['', '[]', '{"v":2,"entries":[]}', '{"v":1,"entries":[{}]}', '{"v":1,"entries":[],"title":""}', `{"v":1,"entries":[]}${' '.repeat(5_000_000)}`]) expect(await unpackPiece(await deflated(text)), text.slice(0, 40)).toBeNull();
  });
});
