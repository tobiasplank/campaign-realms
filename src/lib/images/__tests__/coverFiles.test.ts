/** The two files of a campaign's own cover */
import { describe, expect, it, vi } from 'vitest';
import { COVER_BYTES_MAX, COVER_SIZES, coverSteps, fitCover, SMALL_COVER } from '../compressor';
import { smallCover, smallCoverPath } from '../coverFiles';

const folder = '/api/assets/campaign-thumbnails/u1';

describe('smallCover', () => {
  it('names the small file beside a large one', () => {
    expect(smallCover(`${folder}/a-large.webp`)).toBe(`${folder}/a-large-thumb.webp`);
    expect(smallCover(`${folder}/a-large.jpg`)).toBe(`${folder}/a-large-thumb.jpg`);
    expect(smallCoverPath('u1/a-large.webp')).toBe('u1/a-large-thumb.webp');
  });

  it('keeps covers with one file, paintings and nothing', () => {
    for (const url of [`${folder}/a.webp`, '/art/banner-coast.webp', 'https://example.test/a-large.webp', '/api/assets/campaign-assets-secure/a-large.webp', null]) expect(smallCover(url)).toBe(url);
  });
});

describe('coverSteps', () => {
  it('goes from the largest size to the small one, never larger than the picture', () => {
    expect(coverSteps(4000, 2250).map(({ width }) => width)).toEqual([2560, 1920, 1600, 1280]);
    expect(coverSteps(4000, 2250)[0]).toEqual({ width: 2560, height: 1440 });
    expect(coverSteps(4000, 3000)[0]).toEqual({ width: 2560, height: 1920 });
  });

  it('names a size once', () => {
    expect(coverSteps(1000, 500)).toEqual([{ width: 1000, height: 500 }]);
    expect(coverSteps(1700, 900).map(({ width }) => width)).toEqual([1700, 1600, 1280]);
  });

  it('ends with the size of the small file', () => {
    expect(COVER_SIZES.at(-1)).toEqual(SMALL_COVER);
  });
});

describe('fitCover', () => {
  const steps = coverSteps(4000, 2250);
  const blob = (size: number) => new Blob([new Uint8Array(size)]);

  it('takes the first size that fits', async () => {
    const draw = vi.fn(async ({ width }: { width: number }) => blob(width > 1920 ? COVER_BYTES_MAX + 1 : COVER_BYTES_MAX));
    expect((await fitCover(steps, draw)).size.width).toBe(1920);
    expect(draw).toHaveBeenCalledTimes(2);
  });

  it('gives the smallest one when none fits, so the server can say so', async () => {
    expect((await fitCover(steps, async () => blob(COVER_BYTES_MAX + 1))).size.width).toBe(1280);
  });
});
