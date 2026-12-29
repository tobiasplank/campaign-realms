import { describe, expect, it, vi } from 'vitest';
import { encodePicture, loadedOnce, type EncodeTools } from '../encode';
import { pictureBlob } from '../pictureBlob';

/** A canvas that remembers what was painted below the picture */
function canvasOf() {
  const context = { getImageData: () => ({ data: new Uint8ClampedArray(16), width: 2, height: 2 }), fillRect: vi.fn(), globalCompositeOperation: 'source-over', fillStyle: '' };
  return { canvas: { width: 2, height: 2, getContext: () => context } as unknown as HTMLCanvasElement, context };
}
const blob = (type: string) => new Blob([new Uint8Array(4)], { type });
/** A browser that answers with a PNG when it is asked for WebP */
const withoutWebp: EncodeTools['write'] = async (_canvas, type) => blob(type === 'image/webp' ? 'image/png' : type);

describe('writing a picture', () => {
  it('takes the WebP of the browser and loads no encoder', async () => {
    const encoder = vi.fn();
    expect((await encodePicture(canvasOf().canvas, 0.8, { write: async (_canvas, type) => blob(type), encoder })).type).toBe('image/webp');
    expect(encoder).not.toHaveBeenCalled();
  });

  it('never stores the PNG of a browser that cannot write WebP', async () => {
    const encode = vi.fn(async () => new ArrayBuffer(7));
    const made = await encodePicture(canvasOf().canvas, 0.85, { write: withoutWebp, encoder: async () => encode });
    expect(made.type).toBe('image/webp');
    expect(made.size).toBe(7);
    expect(encode).toHaveBeenCalledWith(expect.anything(), { quality: 85 });
  });

  it('asks a browser that refused only once', async () => {
    const write = vi.fn(withoutWebp);
    const tools: EncodeTools = { write, encoder: async () => async () => new ArrayBuffer(7) };
    await encodePicture(canvasOf().canvas, 0.8, tools);
    expect((await encodePicture(canvasOf().canvas, 0.8, tools)).type).toBe('image/webp');
    expect(write).toHaveBeenCalledTimes(1);
  });

  it('loads the encoder once, and tries again after a failure', async () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const load = vi.fn(async () => async () => new ArrayBuffer(7)).mockRejectedValueOnce(new Error('offline'));
    const tools: EncodeTools = { write: withoutWebp, encoder: loadedOnce(load) };
    const types = [];
    for (let picture = 0; picture < 3; picture++) types.push((await encodePicture(canvasOf().canvas, 0.8, tools)).type);
    expect(types).toEqual(['image/jpeg', 'image/webp', 'image/webp']);
    expect(load).toHaveBeenCalledTimes(2);
    quiet.mockRestore();
  });

  it('writes JPEG on a white ground when the encoder does not load', async () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { canvas, context } = canvasOf();
    const made = await encodePicture(canvas, 0.8, { write: withoutWebp, encoder: () => Promise.reject(new Error('offline')) });
    expect(made.type).toBe('image/jpeg');
    expect(context).toMatchObject({ globalCompositeOperation: 'destination-over', fillStyle: 'white' });
    expect(context.fillRect).toHaveBeenCalledWith(0, 0, 2, 2);
    quiet.mockRestore();
  });

  it('refuses a browser that writes neither', async () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await expect(encodePicture(canvasOf().canvas, 0.8, { write: async () => blob('image/png'), encoder: () => Promise.reject(new Error('offline')) })).rejects.toThrow('encoding failed');
    quiet.mockRestore();
  });

  it('gives stored bytes the type they were written in', () => {
    expect(pictureBlob(new Uint8Array([0xff, 0xd8])).type).toBe('image/jpeg');
    expect(pictureBlob(new Uint8Array([0x89, 0x50])).type).toBe('image/png');
    expect(pictureBlob(new Uint8Array([0x52, 0x49])).type).toBe('image/webp');
  });
});
