import { describe, expect, it } from 'vitest';
import { newDrawingHead } from '../head';
import { openPiece, sealPiece } from '../seal';
import { knownText, parseDrawingAction, parseKnown, parseSealedPieces } from '../wire';
import { idOf } from './examples';

const at = { campaignId: idOf(1), drawingId: idOf(2), slot: 3, revision: 4 };

describe('sealed pieces', () => {
  it('open only with their key and in their place', async () => {
    const { key } = newDrawingHead();
    const content = new Uint8Array([1, 2, 3]);
    const sealed = await sealPiece(key, at, content);
    expect(await openPiece(key, at, sealed)).toEqual(content);
    for (const other of [{ campaignId: idOf(9) }, { drawingId: idOf(9) }, { slot: 4 }, { revision: 3 }]) expect(await openPiece(key, { ...at, ...other }, sealed)).toBeNull();
    expect(await openPiece(newDrawingHead().key, at, sealed)).toBeNull();
    expect(parseSealedPieces([{ slot: 3, revision: 4, ...sealed }])).toEqual([{ slot: 3, revision: 4, ...sealed }]);
  });

  it('are refused in other shapes and sizes', async () => {
    const piece = { slot: 0, revision: 1, ...(await sealPiece(newDrawingHead().key, at, new Uint8Array(5))) };
    for (const change of [{ slot: 64 }, { slot: -1 }, { revision: 0 }, { revision: 1.5 }, { iv: piece.iv.slice(4) }, { iv: 5 }, { ciphertext: piece.ciphertext.slice(4) }, { ciphertext: '*'.repeat(1368) }, { author: 'me' }]) expect(parseSealedPieces([{ ...piece, ...change }]), JSON.stringify(change)).toBeNull();
    expect(parseSealedPieces([piece, piece])).toBeNull();
    expect(parseSealedPieces([])).toBeNull();
    expect(parseSealedPieces(null)).toBeNull();
  });

  it('name the known revisions by position', () => {
    expect(knownText(new Map([[2, 7], [0, 1]]))).toBe('1,0,7');
    expect(knownText(new Map())).toBe('');
    expect(parseKnown('1,0,7')).toEqual([1, 0, 7]);
    expect([parseKnown(null), parseKnown('')]).toEqual([[], []]);
    for (const text of ['1,', 'a', '-1', '1.5', '1'.repeat(10), Array(65).fill(1).join(',')]) expect(parseKnown(text), text).toBeNull();
  });

  it('take only known actions', () => {
    const link = { action: 'link', drawingId: idOf(1), mapId: idOf(2) };
    expect(parseDrawingAction(link)).toEqual(link);
    expect(parseDrawingAction({ action: 'copy', drawingId: idOf(1) })).toEqual({ action: 'copy', drawingId: idOf(1) });
    for (const wrong of [{ ...link, mapId: 'x' }, { ...link, action: 'copy' }, { ...link, action: 'drop' }, { ...link, more: 1 }, { action: 'copy' }, null]) expect(parseDrawingAction(wrong)).toBeNull();
    const file = (number: number) => `${idOf(8)}/${idOf(number)}.bin`;
    const tidy = { action: 'tidy', drawingId: idOf(1), mapId: idOf(2), revision: 3, keep: [file(1)], replaced: [file(2)] };
    expect(parseDrawingAction(tidy)).toEqual(tidy);
    expect(parseDrawingAction({ ...tidy, replaced: [] })).not.toBeNull();
    for (const change of [{ keep: [] }, { keep: undefined }, { replaced: ['x.bin'] }, { replaced: [file(2), file(2)] }, { replaced: Array.from({ length: 101 }, (_, index) => file(index)) }, { revision: 0 }, { mapId: 'x' }, { action: 'link' }, { action: 'copy' }]) expect(parseDrawingAction({ ...tidy, ...change }), JSON.stringify(change).slice(0, 80)).toBeNull();
  });
});
