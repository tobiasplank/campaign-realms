import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MapSheet } from '../mapSheet';
import type { StagePayload } from '../stage';
import type { Opened } from '../store';

const upload = vi.fn();
const gone = vi.fn();
const change = vi.fn();
const put = vi.fn();
vi.mock('../../wiki/imageUpload', () => ({ uploadScaledImage: () => upload() }));
vi.mock('../../wiki/images', async (original) => ({ ...(await original<typeof import('../../wiki/images')>()), deleteWikiImage: async (path: string) => gone(path) }));
vi.mock('../../images/encode', () => ({ encodePicture: async () => new Blob(['x']) }));
vi.mock('../../maps/view/draw', () => ({ drawMap: () => undefined, neededTiles: () => [] }));
vi.mock('../store', () => ({ changeStage: (_context: unknown, step: (stage: StagePayload) => StagePayload) => change(step), showPiece: (_context: unknown, piece: unknown) => put(piece), takeOff: vi.fn() }));

const kept = new Map<string, string>();
vi.stubGlobal('document', { createElement: () => ({ getContext: () => ({}) }) });
vi.stubGlobal('window', { localStorage: { getItem: (name: string) => kept.get(name) ?? null, setItem: (name: string, value: string) => void kept.set(name, value), removeItem: (name: string) => void kept.delete(name) } });
afterAll(() => vi.unstubAllGlobals());

const { renewMap, showMap, stageIdOf, stateOf } = await import('../mapStore');
const { shownSheet } = await import('../shownSheets');
const { ContentRequestError } = await import('../../campaignContent/client');
const { WikiImageError } = await import('../../wiki/images');

const id = (n: number) => `00000000-0000-7000-8000-${String(n).padStart(12, '0')}`;
const context = { campaignId: id(1), keys: { keys: { dm: { key: new Uint8Array(32) } } }, identity: {} } as unknown as Opened;
const image = { path: 'new.bin', key: 'k', width: 800, height: 600 };
const sheet: MapSheet = { scene: { id: 'x', size: { width: 800, height: 600 }, start: { x: 0, y: 0 }, parts: [], fog: null }, title: 'Coast', grid: null, places: [], source: 'secret/map.bin' };
const map = { stageId: id(3), state: id(4), sheet };
const table = (shown: unknown) => ({ v: 1, shown, session: null, today: [] });

beforeEach(() => {
  vi.resetAllMocks();
  kept.clear();
  upload.mockResolvedValue(image);
  put.mockImplementation(async (piece: unknown) => table(piece));
});

describe('showing a map', () => {
  it('writes only its picture and words, and remembers what it showed', async () => {
    expect(await showMap(context, map)).toBe(true);
    expect(put.mock.calls[0][0]).toEqual({ type: 'map', id: id(3), at: expect.any(String), image, state: id(4), title: 'Coast' });
    expect(JSON.stringify(put.mock.calls[0][0])).not.toContain('secret');
    expect(shownSheet(id(4))).toBe(sheet);
    expect(gone).not.toHaveBeenCalled();
  });

  it('touches nothing on the table when there is no room for the picture', async () => {
    upload.mockRejectedValue(new WikiImageError(413, ''));
    await expect(showMap(context, map)).rejects.toThrow();
    expect([put.mock.calls.length, gone.mock.calls.length]).toEqual([0, 0]);
  });

  it('takes the picture back when the table surely refused it', async () => {
    put.mockRejectedValue(new ContentRequestError(403, ''));
    await expect(showMap(context, map)).rejects.toThrow();
    expect(gone.mock.calls).toEqual([['new.bin']]);
    expect(kept.size).toBe(0);
  });

  it('remembers the file when nobody knows whether it lies there', async () => {
    put.mockRejectedValue(new TypeError('Failed to fetch'));
    await expect(showMap(context, map)).rejects.toThrow();
    expect(gone).not.toHaveBeenCalled();
    expect([...kept.values()].join()).toContain('new.bin');
  });

  it('draws nothing anew when something else lies there by now', async () => {
    const other = table({ type: 'map', id: id(9), at: '2026-12-31T18:00:00.000Z', image: { path: 'other.bin' }, state: id(8) });
    change.mockImplementation(async (step: (stage: unknown) => unknown) => step(other));
    expect(await renewMap(context, map)).toBe(false);
    expect(gone.mock.calls).toEqual([['new.bin']]);
  });
});

it('gives a map and each group ids of their own that name neither', async () => {
  const ids = await Promise.all([null, `p:${id(6)}`, `c:${id(6)}`].map((group) => stageIdOf(context, id(5), group)));
  expect(new Set(ids).size).toBe(3);
  expect(ids).toEqual(await Promise.all([null, `p:${id(6)}`, `c:${id(6)}`].map((group) => stageIdOf(context, id(5), group))));
  for (const one of [...ids, await stateOf(context, sheet)]) expect(one).not.toMatch(new RegExp(`${id(5)}|${id(6)}|secret`));
});
