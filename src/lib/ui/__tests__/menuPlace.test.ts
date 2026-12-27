import { describe, expect, it } from 'vitest';
import { menuPlace, outOfSight } from '../menuPlace';

const view = { width: 400, height: 800 };
const menu = { width: 240, height: 200 };
const button = (left: number, top: number) => ({ left, right: left + 36, top, bottom: top + 36 });

describe('menuPlace', () => {
  it('opens below the button, at the edge asked for', () => {
    expect(menuPlace(button(340, 100), menu, view, 'right')).toEqual({ left: 136, top: 142, maxHeight: 650 });
    expect(menuPlace(button(20, 100), menu, view, 'left')).toMatchObject({ left: 20, top: 142 });
  });

  it('takes the other edge where the first one leaves the window', () => {
    expect(menuPlace(button(20, 100), menu, view, 'right').left).toBe(20);
    expect(menuPlace(button(340, 100), menu, view, 'left').left).toBe(136);
  });

  it('stays inside the window where neither edge fits', () => {
    expect(menuPlace(button(180, 100), { ...menu, width: 380 }, view, 'right').left).toBe(8);
    expect(menuPlace(button(180, 100), menu, view, 'left').left).toBe(152);
  });

  it('opens above the button near the bottom', () => {
    expect(menuPlace(button(340, 700), menu, view, 'right')).toMatchObject({ top: 494, maxHeight: 686 });
  });

  it('keeps the side with more room and scrolls when the menu fits nowhere', () => {
    expect(menuPlace(button(340, 300), { ...menu, height: 900 }, view, 'right')).toMatchObject({ top: 342, maxHeight: 450 });
    expect(menuPlace(button(340, 500), { ...menu, height: 900 }, view, 'right')).toMatchObject({ top: 8, maxHeight: 486 });
  });
});

describe('outOfSight', () => {
  const window = { left: 0, top: 0, right: 400, bottom: 800 };
  const list = { left: 20, top: 200, right: 380, bottom: 500 };

  it('leaves a button that still shows a little', () => {
    expect(outOfSight(button(100, 300), [window, list])).toBe(false);
    expect(outOfSight(button(100, 165), [window, list])).toBe(false);
    expect(outOfSight(button(100, 499), [window, list])).toBe(false);
  });

  it('names one that left the list it scrolls in, though it is inside the window', () => {
    expect(outOfSight(button(100, 164), [window, list])).toBe(true);
    expect(outOfSight(button(100, 500), [window, list])).toBe(true);
    expect(outOfSight(button(380, 300), [window, list])).toBe(true);
    expect(outOfSight(button(100, 164), [window])).toBe(false);
  });
});
