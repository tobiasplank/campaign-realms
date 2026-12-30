import { describe, expect, it } from 'vitest';
import { ammoCount, ammoLevel, shotLine } from '../ammunition';

const bow = { item: 'srd:item:shortbow', quantity: 1 };
const good = { item: 'srd:item:arrows', quantity: 2, condition: 'good' };
const worn = { item: 'srd:item:arrows', quantity: 1, condition: 'worn' };

describe('ammunition', () => {
  it('counts the pieces of every condition', () => {
    expect(ammoCount([bow, good, worn], 'srd:item:arrows')).toBe(3);
    expect(ammoCount([bow], 'srd:item:arrows')).toBe(0);
  });

  it('says when it runs out', () => {
    expect([0, 1, 3, 4].map(ammoLevel)).toEqual(['none', 'low', 'low', 'enough']);
  });

  it('takes from a line that still has a piece after the shots under way', () => {
    const lines = [bow, good, worn];
    expect([0, 1, 2, 3].map((shots) => shotLine(lines, 'srd:item:arrows', shots))).toEqual([good, good, worn, null]);
  });
});
