import { describe, expect, it } from 'vitest';
import { endSpeed, swipeCloses } from '../sheetSwipe';

describe('swiping a sheet away', () => {
  it('closes when it was drawn far enough, however slowly', () => {
    expect(swipeCloses(141, 0, 700)).toBe(true);
    expect(swipeCloses(139, 0, 700)).toBe(false);
    // A low sheet needs less
    expect(swipeCloses(61, 0, 200)).toBe(true);
  });

  it('closes with a flick, but not with a twitch', () => {
    expect(swipeCloses(50, 0.8, 700)).toBe(true);
    expect(swipeCloses(20, 2, 700)).toBe(false);
  });

  it('stays when the finger goes back up before it lets go', () => {
    expect(swipeCloses(300, -0.4, 700)).toBe(false);
  });

  it('takes the speed from the last movement and none from a finger that rested', () => {
    const trace = [
      { at: 100, y: 200 },
      { at: 150, y: 250 },
    ];
    expect(endSpeed(trace, 160)).toBe(1);
    expect(endSpeed(trace, 400)).toBe(0);
    expect(endSpeed([], 0)).toBe(0);
  });
});
