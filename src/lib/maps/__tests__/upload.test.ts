/** Sending a map picture (plan 09, phase 2): order, retries, giving up and taking files back */
import sharp from 'sharp';
import { describe, expect, it, vi } from 'vitest';
import { parseMap } from '../map';
import { packPlan } from '../tiles';
import { checkMapFile, MapUploadError, SendError, uploadMapPicture, type MapUploadParts } from '../upload';

const size = { width: 5000, height: 1300 };
const plan = packPlan(size);
const png = new Blob([new Uint8Array(await sharp({ create: { width: 20, height: 20, channels: 3, background: '#567' } }).png().toBuffer())]);
const target = { campaignId: 'c', mapId: 'm' };
const pathOf = (index: number) => `00000000-0000-4000-8000-000000000001/00000000-0000-4000-8000-${String(index).padStart(12, '0')}.bin`;

function setUp(answer: (index: number, tries: number) => void = () => undefined) {
  const tries = new Map<number, number>();
  let busy = 0;
  const close = vi.fn();
  const removed: string[] = [];
  const parts: MapUploadParts = {
    cutter: async () => ({
      size,
      close,
      file: async (index) => {
        busy += 1;
        expect(busy).toBe(1);
        await Promise.resolve();
        busy -= 1;
        return { bytes: new Uint8Array([index, ...plan[index].map(() => 0)]), lengths: plan[index].map(() => 50 + index) };
      },
    }),
    send: async (at, bytes) => {
      expect(at).toEqual(target);
      const index = bytes[0];
      const count = (tries.get(index) ?? 0) + 1;
      tries.set(index, count);
      await Promise.resolve();
      answer(index, count);
      return pathOf(index);
    },
    remove: async (_campaign, paths) => void removed.push(...paths),
    wait: async () => undefined,
  };
  return { parts, tries, removed, close };
}

const problemOf = (run: Promise<unknown>) => run.then(() => 'none', (err: unknown) => (err instanceof MapUploadError ? err.problem : err));

describe('uploadMapPicture', () => {
  it('keeps the files in the order of the plan, and the payload opens', async () => {
    const { parts, close } = setUp();
    const progress: number[] = [];
    const picture = await uploadMapPicture(target, png, { onProgress: ({ stored }) => progress.push(stored) }, parts);
    expect(picture.files.map((file) => file.path)).toEqual(plan.map((_, index) => pathOf(index)));
    expect(parseMap({ v: 1, title: 'a', folder: '', placeId: null, picture, grid: null, cell: null, north: 0, links: [] })).not.toBeNull();
    expect(progress).toEqual(Array.from({ length: plan.length + 1 }, (_, index) => index));
    expect(close).toHaveBeenCalledOnce();
  });

  it('sends a file again when the line breaks', async () => {
    const { parts, tries, removed } = setUp((index, count) => {
      if (index === 1 && count < 3) throw new TypeError('Failed to fetch');
    });
    await uploadMapPicture(target, png, {}, parts);
    expect(tries.get(1)).toBe(3);
    expect(removed).toEqual([]);
  });

  it('gives up after four tries and takes back what it stored', async () => {
    const { parts, tries, removed, close } = setUp((index) => {
      if (index === 2) throw new TypeError('Failed to fetch');
    });
    expect(await problemOf(uploadMapPicture(target, png, {}, parts))).toBe('failed');
    expect(tries.get(2)).toBe(4);
    expect(removed.length).toBeGreaterThan(0);
    expect(removed).not.toContain(pathOf(2));
    expect(close).toHaveBeenCalledOnce();
  });

  it('asks only once when the storage is full, and again when the server is busy', async () => {
    const full = setUp((index) => {
      if (index === 1) throw new SendError(413, 'Full');
    });
    const err = await uploadMapPicture(target, png, {}, full.parts).catch((reason: unknown) => reason);
    expect(err).toMatchObject({ problem: 'full', message: 'Full' });
    expect(full.tries.get(1)).toBe(1);
    const busy = setUp((index, count) => {
      if (index === 1 && count === 1) throw new SendError(503, '');
    });
    await uploadMapPicture(target, png, {}, busy.parts);
    expect(busy.tries.get(1)).toBe(2);
  });

  it('stops when the member stops it', async () => {
    const stop = new AbortController();
    const { parts, tries, removed } = setUp((index) => {
      if (index === 0) stop.abort();
    });
    expect(await problemOf(uploadMapPicture(target, png, { signal: stop.signal }, parts))).toBe('stopped');
    expect(tries.size).toBeLessThan(plan.length);
    expect(removed).toContain(pathOf(0));
  });

  it('says when the browser can not read the picture', async () => {
    const { parts } = setUp();
    expect(await problemOf(uploadMapPicture(target, png, {}, { ...parts, cutter: async () => null }))).toBe('unreadable');
  });
});

describe('checkMapFile', () => {
  it('refuses other files and pictures that would fill the memory', async () => {
    expect(await problemOf(checkMapFile(new Blob(['<svg/>'])))).toBe('type');
    const huge = new Uint8Array(await png.arrayBuffer());
    new DataView(huge.buffer).setUint32(16, 60_000);
    new DataView(huge.buffer).setUint32(20, 60_000);
    expect(await problemOf(checkMapFile(new Blob([huge])))).toBe('too-large');
    expect(await checkMapFile(png)).toEqual({ type: 'image/png', width: 20, height: 20 });
  });
});
