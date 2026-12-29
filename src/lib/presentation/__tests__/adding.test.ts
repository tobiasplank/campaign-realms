import { describe, expect, it, vi } from 'vitest';
import { WikiImageError } from '../../wiki/images';
import { addPictures, nameOf } from '../adding';

const files = (count: number) => Array.from({ length: count }, (_, n) => new File(['x'], `${n}.png`));
const steps = (over: Partial<Parameters<typeof addPictures>[1]> = {}) => ({ store: async (file: File) => file.name, place: vi.fn(async () => undefined), progress: vi.fn(), stopped: () => false, ...over });

describe('adding several pictures', () => {
  it('stores one after another and writes the album in few steps', async () => {
    const all = steps();
    const result = await addPictures(files(12), all);
    expect(result.ids).toHaveLength(12);
    expect(all.place).toHaveBeenCalledTimes(3);
    expect(all.progress).toHaveBeenLastCalledWith(12);
  });
  it('goes on after a file that is no picture', async () => {
    const result = await addPictures(files(3), steps({ store: async (file) => (file.name === '1.png' ? Promise.reject(new DOMException('', 'InvalidStateError')) : file.name) }));
    expect(result.failed.map(({ file, reason }) => [file.name, reason])).toEqual([['1.png', 'unreadable']]);
    expect(result.ids).toEqual(['0.png', '2.png']);
  });
  it('ends when there is no room, and names what was not tried', async () => {
    const result = await addPictures(files(4), steps({ store: async (file) => (file.name === '1.png' ? Promise.reject(new WikiImageError(413, 'full')) : file.name) }));
    expect(result.failed[0]?.reason).toBe('space');
    expect(result.left).toHaveLength(2);
  });
  it('stops, and what is stored still gets its album', async () => {
    let stopped = false;
    const all = steps({ stopped: () => stopped, progress: (done) => void (stopped = done === 2) });
    const result = await addPictures(files(5), all);
    expect([result.ids.length, result.left.length]).toEqual([2, 3]);
    expect(all.place).toHaveBeenCalledWith(['0.png', '1.png']);
  });
  it('keeps pictures whose album could not be written', async () => {
    const result = await addPictures(files(2), steps({ place: () => Promise.reject(new Error('gone')) }));
    expect(result.unplaced).toEqual(result.ids);
  });
  it('takes the name from the file', () => {
    expect(nameOf({ name: 'Old_harbour at night.final.png' })).toBe('Old harbour at night.final');
    expect(nameOf({ name: '.png' })).toBeUndefined();
    expect(nameOf({ name: `${'x'.repeat(200)}.webp` })).toHaveLength(80);
  });
});
