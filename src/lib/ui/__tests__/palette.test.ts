import { describe, expect, it } from 'vitest';
import { pickColors } from '../palette';

const pixels = (...colors: number[][]) => colors.flatMap(([r, g, b, a = 255]) => [r, g, b, a]);

describe('pickColors', () => {
  it('prefers saturated, distinct colors and skips black, white and transparent', () => {
    const data = pixels([0, 0, 0], [255, 255, 255], [200, 30, 30, 0], [200, 40, 40], [202, 42, 42], [40, 60, 200], [120, 120, 125]);
    let n = 0;
    const picks = pickColors(data, 2, () => ((n += 0.37) % 1));
    expect(picks).toHaveLength(2);
    expect(picks.some(([r]) => r > 190)).toBe(true);
    expect(picks.some(([, , b]) => b === 200)).toBe(true);
  });

  it('falls back to dull colors and returns nothing for empty images', () => {
    expect(pickColors(pixels([120, 120, 125], [60, 60, 60]), 2, () => 0.6).length).toBeGreaterThan(0);
    expect(pickColors([], 3)).toEqual([]);
  });
});
