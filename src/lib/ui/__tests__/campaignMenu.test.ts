import { describe, expect, it } from 'vitest';
import { nextIndex } from '../campaignMenu';

describe('arrow keys in a panel of the menu', () => {
  it('go through the entries and around at both ends', () => {
    expect(nextIndex('ArrowDown', 0, 3)).toBe(1);
    expect(nextIndex('ArrowDown', 2, 3)).toBe(0);
    expect(nextIndex('ArrowUp', 0, 3)).toBe(2);
    expect(nextIndex('Home', 2, 3)).toBe(0);
    expect(nextIndex('End', 0, 3)).toBe(2);
  });

  it('lead from the button into the panel, and leave every other key alone', () => {
    expect(nextIndex('ArrowDown', -1, 3)).toBe(0);
    expect(nextIndex('ArrowDown', -1, 0)).toBeNull();
    expect(nextIndex('Tab', 1, 3)).toBeNull();
  });
});
