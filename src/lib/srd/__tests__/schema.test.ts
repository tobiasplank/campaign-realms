/** Field names of schema problems shown to users (audit fix plan WP-10). */
import { describe, expect, it } from 'vitest';
import { parseContentData, problemFields } from '../schema';

describe('problemFields', () => {
  it('names each field once and leaves the English problem text out', () => {
    const problems = ['data.speed.walk: not an integer in 0..1000', 'data.name: missing language de', 'data.name: not a localized text'];
    expect(problemFields(problems)).toBe('data.speed.walk, data.name');
  });

  it('stops after the limit', () => {
    expect(problemFields(['a: x', 'b: x', 'c: x'], 2)).toBe('a, b');
  });
});

describe('repair power of spells (plan 20261215_plan_play_streams_and_casting.md, phase R)', () => {
  const spell = {
    level: 2,
    school: 'transmutation',
    classes: ['wizard'],
    castingTime: { en: '1 minute' },
    ritual: false,
    range: { en: 'Touch' },
    components: ['V', 'S'],
    concentration: false,
    duration: { en: 'Instantaneous' },
  };

  it('accepts spells with and without a repair power', () => {
    expect(parseContentData('spell', spell)).toEqual(spell);
    const strong = { ...spell, repair: { stages: 3, aboveDefault: false, broken: true } };
    expect(parseContentData('spell', strong)).toEqual(strong);
  });

  it('rejects powers out of range, with wrong types or unknown keys', () => {
    expect(parseContentData('spell', { ...spell, repair: { stages: 0, aboveDefault: false, broken: false } })).toBeNull();
    expect(parseContentData('spell', { ...spell, repair: { stages: 6, aboveDefault: false, broken: false } })).toBeNull();
    expect(parseContentData('spell', { ...spell, repair: { stages: 1, aboveDefault: 'yes', broken: false } })).toBeNull();
    expect(parseContentData('spell', { ...spell, repair: { stages: 1, aboveDefault: false } })).toBeNull();
    expect(parseContentData('spell', { ...spell, repair: { stages: 1, aboveDefault: false, broken: false, extra: 1 } })).toBeNull();
    expect(parseContentData('spell', { ...spell, repair: 2 })).toBeNull();
  });
});
