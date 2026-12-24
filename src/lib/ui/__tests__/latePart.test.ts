import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { latePart } from '../latePart';

describe('latePart', () => {
  /** What happens to each style file asked for, in order */
  let answers: ('there' | 'gone')[] = [];
  const remove = vi.fn();
  beforeEach(() => {
    remove.mockClear();
    vi.stubGlobal('document', {
      createElement: () => ({ remove }),
      head: { append: (link: { onload: () => void; onerror: () => void }) => queueMicrotask(answers.shift() === 'there' ? link.onload : link.onerror) },
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('fetches once for everybody who asks', async () => {
    answers = ['there'];
    const load = vi.fn(async () => ({ default: 'dialog', styles: '/paper.css' }));
    const part = latePart(load);
    expect(await Promise.all([part.fetch(), part.fetch()])).toEqual(['dialog', 'dialog']);
    await part.fetch();
    expect(load).toHaveBeenCalledTimes(1);
    expect(part.ready()).toBe('dialog');
  });

  it('tries again when its styles could not be loaded', async () => {
    answers = ['gone', 'gone', 'there'];
    const part = latePart(async () => ({ default: 'dialog', styles: '/paper.css' }));
    await expect(part.fetch()).rejects.toThrow('styles');
    expect(part.ready()).toBeNull();
    await expect(part.fetch()).rejects.toThrow('styles');
    expect(remove).toHaveBeenCalledTimes(2);
    expect(await part.fetch()).toBe('dialog');
    expect(part.ready()).toBe('dialog');
  });

  it('tries again when its file could not be loaded', async () => {
    const load = vi.fn<() => Promise<{ default: string }>>().mockRejectedValueOnce(new Error('gone')).mockResolvedValue({ default: 'dialog' });
    const part = latePart(load);
    await expect(part.fetch()).rejects.toThrow('gone');
    expect(await part.fetch()).toBe('dialog');
  });
});
