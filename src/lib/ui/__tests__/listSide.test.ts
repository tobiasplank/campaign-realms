import { describe, expect, it } from 'vitest';
import { opensAbove } from '../listSide';

const view = { top: 0, bottom: 900 };
const field = (top: number) => ({ top, bottom: top + 40 });

describe('opensAbove', () => {
  it('opens below where the list has room', () => {
    expect(opensAbove(field(300), 260, view, [{ top: 100, bottom: 700 }])).toBe(false);
  });

  it('opens above at the lower edge of a wizard and of the window', () => {
    expect(opensAbove(field(500), 260, view, [{ top: 100, bottom: 700 }])).toBe(true);
    expect(opensAbove(field(700), 260, view, [])).toBe(true);
  });

  it('asks the wizard alone where the window is too low for both sides', () => {
    const low = { top: 0, bottom: 400 };
    expect(opensAbove(field(200), 260, low, [{ top: -500, bottom: 300 }])).toBe(true);
    expect(opensAbove(field(200), 260, low, [{ top: -500, bottom: 900 }])).toBe(false);
  });

  it('stays below where nothing has room', () => {
    expect(opensAbove(field(100), 260, view, [{ top: 50, bottom: 200 }])).toBe(false);
  });
});
