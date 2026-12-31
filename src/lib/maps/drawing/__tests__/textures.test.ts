import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openTextures } from '../textures';

const asked: string[] = [];
let line = true;
class FakeImage {
  src = '';
  async decode() {
    asked.push(this.src);
    if (!line) throw new Error('no line');
  }
}

describe('pictures of materials', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('window', new EventTarget());
    vi.stubGlobal('Image', FakeImage);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    asked.length = 0;
    line = false;
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });
  const opened = () => {
    const [arrived, problem] = [vi.fn(), vi.fn()];
    const textures = openTextures(arrived, problem);
    return { arrived, problem, textures, meadow: () => textures.get('meadow@1', 64) };
  };
  const settle = () => vi.advanceTimersByTimeAsync(0);

  it('tries again as soon as the line is back, and says that nothing is missing any more', async () => {
    const { arrived, problem, textures, meadow } = opened();
    expect(meadow()).toBeNull();
    await settle();
    expect(problem.mock.calls).toEqual([[true]]);
    // Painting on doesn't ask again
    meadow();
    await settle();
    expect(asked).toHaveLength(1);
    line = true;
    window.dispatchEvent(new Event('online'));
    window.dispatchEvent(new Event('online'));
    await settle();
    expect([asked.length, new Set(asked).size, arrived.mock.calls.length, problem.mock.calls.at(-1)]).toEqual([2, 1, 1, [false]]);
    expect(meadow()).not.toBeNull();
    await vi.advanceTimersByTimeAsync(300_000);
    expect(asked).toHaveLength(2);
    textures.close();
  });

  it('tries again now and then when the browser never noticed, and stops with the page', async () => {
    const { problem, textures, meadow } = opened();
    meadow();
    await vi.advanceTimersByTimeAsync(5000 + 15_000 + 60_000 + 60_000);
    expect(asked).toHaveLength(5);
    line = true;
    await vi.advanceTimersByTimeAsync(60_000);
    expect([asked.length, problem.mock.calls.at(-1)]).toEqual([6, [false]]);
    line = false;
    textures.get('gravel@1', 64);
    textures.get('earth@1', 64);
    await settle();
    const before = asked.length;
    textures.close();
    window.dispatchEvent(new Event('online'));
    await vi.advanceTimersByTimeAsync(300_000);
    expect(asked).toHaveLength(before);
  });
});
