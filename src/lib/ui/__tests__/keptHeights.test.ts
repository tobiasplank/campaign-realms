import { describe, expect, it } from 'vitest';
import { KEPT_HEIGHTS_MAX, keptHeight, parseKeptHeights, withKeptHeight, type KeptHeights } from '../keptHeights';

describe('kept heights', () => {
  it('reads what it stores and leaves out entries of another shape', () => {
    const heights = withKeptHeight(withKeptHeight({}, 'a', 1440.4, 228.6), 'b', 412, 0);
    expect(parseKeptHeights(JSON.stringify(heights))).toEqual({ a: [1440, 229], b: [412, 0] });
    expect(parseKeptHeights('{"a":[1440,-1],"b":["1440",2],"c":[1440],"d":[1440,99999],"e":[1440,20]}')).toEqual({ e: [1440, 20] });
    for (const broken of [null, '', '{', '[]', '3', 'null']) expect(parseKeptHeights(broken)).toEqual({});
  });

  it('counts only for windows of about the same width', () => {
    const heights: KeptHeights = { a: [1440, 228], b: [1440, 0] };
    expect(keptHeight(heights, 'a', 1425)).toBe(228);
    expect(keptHeight(heights, 'b', 1440)).toBe(0);
    expect(keptHeight(heights, 'a', 1000)).toBeNull();
    expect(keptHeight(heights, 'toString', 1440)).toBeNull();
  });

  it('forgets the areas stored longest ago', () => {
    let heights: KeptHeights = {};
    for (let index = 0; index < KEPT_HEIGHTS_MAX; index++) heights = withKeptHeight(heights, `area-${index}`, 1440, index);
    heights = withKeptHeight(heights, 'area-0', 1440, 5);
    heights = withKeptHeight(heights, 'new', 1440, 7);
    expect(Object.keys(heights)).toHaveLength(KEPT_HEIGHTS_MAX);
    expect(heights['area-0']).toEqual([1440, 5]);
    expect(heights['area-1']).toBeUndefined();
  });
});
