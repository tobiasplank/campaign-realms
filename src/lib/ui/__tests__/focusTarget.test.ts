import { describe, expect, it } from 'vitest';
import { blockFor } from '../focusTarget';

describe('blockFor', () => {
  it('centers what fits and starts tall sections at their heading', () => {
    expect(blockFor(200, 844)).toBe('center');
    expect(blockFor(900, 844)).toBe('start');
    expect(blockFor(1971, 844)).toBe('start');
  });
});
