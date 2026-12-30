import { describe, expect, it } from 'vitest';
import { shortName } from '../shortName';

describe('shortName', () => {
  it('takes the first name of a long one and keeps what fits or says nothing alone', () => {
    expect(shortName('Bram Eisenhand')).toBe('Bram');
    expect(shortName(' Ilva Dorn ')).toBe('Ilva Dorn');
    expect(shortName('Der graue Wanderer')).toBe('Der graue Wanderer');
    expect(shortName('J. Moosgrund')).toBe('J.');
    expect(shortName('Tamsin')).toBe('Tamsin');
  });
});
