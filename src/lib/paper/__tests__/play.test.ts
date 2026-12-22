import { describe, expect, it } from 'vitest';
import { PAPER_LOOKS, choosePlay, openingMs, parseOpened } from '../play';

describe('opening a paper', () => {
  it('plays in full once per kind of paper, then short, and not at all with reduced motion', () => {
    expect(choosePlay('letter', [], false)).toBe('full');
    expect(choosePlay('letter', ['charter'], false)).toBe('full');
    expect(choosePlay('letter', ['letter'], false)).toBe('short');
    expect(choosePlay('letter', [], true)).toBeNull();
  });

  it('never takes longer than 1.6 seconds, short versions 0.3', () => {
    for (const look of PAPER_LOOKS) {
      expect(openingMs(look, 'full')).toBeLessThanOrEqual(1600);
      expect(openingMs(look, 'short')).toBe(300);
    }
  });

  it('reads the device memory strictly', () => {
    expect(parseOpened(null)).toEqual([]);
    expect(parseOpened('{')).toEqual([]);
    expect(parseOpened('{"letter":true}')).toEqual([]);
    expect(parseOpened('["letter","scroll",3,"charter"]')).toEqual(['charter', 'letter']);
  });
});
