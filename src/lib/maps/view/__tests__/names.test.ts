/** Names lie on the map like ink. */
import { describe, expect, it } from 'vitest';
import { fitScale } from '../camera';
import { inkScale } from '../names';

describe('inkScale', () => {
  const onScreen = (size: { width: number; height: number }, screen: number) => inkScale(size) * fitScale(size, { width: screen, height: screen, rim: 0 });

  it('gives names the same share of every whole map, whatever its picture measures', () => {
    expect(onScreen({ width: 8000, height: 5000 }, 1120)).toBeCloseTo(1);
    expect(onScreen({ width: 1000, height: 2000 }, 1120)).toBeCloseTo(1);
  });

  it('shrinks and grows them with the map', () => {
    expect(onScreen({ width: 8000, height: 5000 }, 280)).toBeCloseTo(0.25);
    expect(onScreen({ width: 8000, height: 5000 }, 2240)).toBeCloseTo(2);
  });
});
