/** A held Enter chooses once in menus; other held keys keep repeating */
import { describe, expect, it } from 'vitest';
import { isHeldEnter } from '../heldKey';

describe('isHeldEnter', () => {
  it('is true only for the repeats of Enter', () => {
    expect(isHeldEnter({ key: 'Enter', repeat: false })).toBe(false);
    expect(isHeldEnter({ key: 'Enter', repeat: true })).toBe(true);
    expect(isHeldEnter({ key: 'ArrowDown', repeat: true })).toBe(false);
  });
});
