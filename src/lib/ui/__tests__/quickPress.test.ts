import { describe, expect, it } from 'vitest';
import { QUICK_MS, quickPresses } from '../quickPress';

const press = (timeStamp: number, detail = 1) => ({ timeStamp, detail });

describe('quickPresses', () => {
  it('knows the second half of a double click', () => {
    const isQuick = quickPresses();
    expect(isQuick(press(1000, 1))).toBe(false);
    expect(isQuick(press(1200, 2))).toBe(true);
    // Slower than ours, but still a double click for this device
    expect(isQuick(press(1200 + QUICK_MS + 100, 2))).toBe(true);
  });

  it('knows quick taps that each count as one', () => {
    const isQuick = quickPresses();
    expect([press(1000), press(1250), press(1500)].map(isQuick)).toEqual([false, true, true]);
  });

  it('lets a press through that comes after a moment', () => {
    const isQuick = quickPresses();
    expect(isQuick(press(0))).toBe(false);
    expect(isQuick(press(QUICK_MS))).toBe(false);
  });
});
