import { describe, expect, it } from 'vitest';
import { FogFullError, openFog, openView, sealFog, sealView } from '../seal';
import { coveredMask, withShape } from '../mask';
import { fogJson, isBehind, onSize, parseFog, sameCells, type FogPayload } from '../state';
import type { MapViewPayload } from '../view';

const path = (value: number) => `00000000-0000-4000-8000-000000000090/00000000-0000-4000-8000-${String(value).padStart(12, '0')}.bin`;
const key = (value: number) => Buffer.alloc(32, value).toString('base64');
const size = { width: 300, height: 200 };
const open = withShape(coveredMask(size), { kind: 'box', from: { x: 0, y: 0 }, to: { x: 100, y: 80 } }, true);
const fog: FogPayload = { v: 1, picture: path(9), wanted: open, stored: coveredMask(size), files: [{ path: path(1), key: 0, tiles: [{ level: 0, x: 3, y: 4, length: 900 }] }] };
const [CAMPAIGN, VIEW] = ['00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-0000000000b1'];

describe('fog of a group', () => {
  it('comes back as it was stored', () => {
    expect(parseFog(JSON.parse(JSON.stringify(fogJson(fog))))).toEqual(fog);
    const done = { ...fog, stored: open };
    expect(fogJson(done)).toMatchObject({ stored: null });
    expect(parseFog(JSON.parse(JSON.stringify(fogJson(done))))).toEqual(done);
  });

  it('is refused with anything unexpected', () => {
    const raw = JSON.parse(JSON.stringify(fogJson(fog))) as object;
    for (const wrong of [{ v: 2 }, { more: 1 }, { picture: 'x' }, { width: 0 }, { width: 8193 }, { height: 208 }, { wanted: 'AA==' }, { wanted: null }, { stored: 5 }, { files: null }]) expect(parseFog({ ...raw, ...wrong })).toBeNull();
    expect(parseFog(null)).toBeNull();
  });

  it('is behind until players have all of it from the picture in force', () => {
    expect(isBehind(fog, path(9))).toBe(true);
    expect(isBehind({ ...fog, stored: open }, path(9))).toBe(false);
    expect(isBehind({ ...fog, stored: open }, path(8))).toBe(true);
  });

  it('keeps its cells on a picture of another size', () => {
    const grown = onSize(open, { width: 900, height: 500 });
    expect(sameCells(grown, withShape(coveredMask({ width: 900, height: 500 }), { kind: 'box', from: { x: 0, y: 0 }, to: { x: 100, y: 80 } }, true))).toBe(true);
    expect(sameCells(onSize(grown, size), open)).toBe(true);
    expect(sameCells(onSize(open, { width: 40, height: 40 }), withShape(coveredMask({ width: 40, height: 40 }), { kind: 'all' }, true))).toBe(true);
    expect(onSize(open, size)).toBe(open);
    expect(sameCells(grown, open)).toBe(false);
  });
});

describe('sealed fogs and views', () => {
  it('open only at their place, in their revision and with their key', async () => {
    const sealed = await sealFog(key(1), CAMPAIGN, VIEW, 3, fog);
    expect(await openFog(key(1), CAMPAIGN, VIEW, 3, sealed)).toEqual(fog);
    expect(await openFog(key(1), CAMPAIGN, VIEW, 4, sealed)).toBeNull();
    expect(await openFog(key(1), CAMPAIGN, CAMPAIGN, 3, sealed)).toBeNull();
    expect(await openFog(key(2), CAMPAIGN, VIEW, 3, sealed)).toBeNull();
  });

  it('have one of the sizes the server takes', async () => {
    const { ciphertext } = await sealFog(key(1), CAMPAIGN, VIEW, 1, fog);
    expect(Buffer.from(ciphertext, 'base64').length).toBe(1024);
  });

  it('say when the edges are too many', async () => {
    const wild = coveredMask({ width: 8192, height: 8192 });
    // Noise can't be packed
    let seed = 1;
    const noise = wild.open.map(() => ((seed = (seed * 48271) % 2147483647) >> 8) & 1);
    await expect(sealFog(key(1), CAMPAIGN, VIEW, 1, { ...fog, wanted: { ...wild, open: noise }, stored: wild })).rejects.toThrow(FogFullError);
  });

  it('open a view also after its head got a newer key', async () => {
    const view: MapViewPayload = { v: 1, sheet: '00000000-0000-4000-8000-000000000070', title: 'Cellar', look: 'clouds', mask: { left: 1, top: 2, columns: 3, rows: 1, open: new Uint8Array([1, 0, 1]) }, files: fog.files, grid: null, cell: null, north: 0, places: [] };
    const sealed = await sealView([key(1), key(2)], CAMPAIGN, VIEW, view);
    expect(await openView([key(1), key(2), key(3)], CAMPAIGN, VIEW, sealed)).toEqual(view);
    expect(await openView([key(1)], CAMPAIGN, VIEW, sealed)).toBeNull();
    expect(await openView([key(2)], CAMPAIGN, CAMPAIGN, sealed)).toBeNull();
  });
});
