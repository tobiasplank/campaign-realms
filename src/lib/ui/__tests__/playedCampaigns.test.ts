import { describe, expect, it } from 'vitest';
import { playedText } from '../playedCampaigns';

describe('whom the member plays', () => {
  const names = new Map([['a', 'Edda'], ['b', 'Siv']]);

  it('names every character in the language of the page', () => {
    expect(playedText('Du spielst {characters}', ['a'], names, 'de')).toBe('Du spielst Edda');
    expect(playedText('Du spielst {characters}', ['a', 'b'], names, 'de')).toBe('Du spielst Edda und Siv');
  });

  it('waits until all of them are known', () => {
    expect(playedText('You play {characters}', ['a', 'c'], names, 'en')).toBeNull();
    expect(playedText('You play {characters}', [], names, 'en')).toBeNull();
  });
});
