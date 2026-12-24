import { describe, expect, it } from 'vitest';
import { pickLanguages } from '../load';

describe('pickLanguages', () => {
  it('keeps the first requested language a text has', () => {
    expect(pickLanguages({ en: 'Fighter', de: 'Kaempfer', fr: 'Guerrier' }, ['de', 'en'])).toEqual({ de: 'Kaempfer' });
    expect(pickLanguages({ en: 'Fighter', fr: 'Guerrier' }, ['de', 'en'])).toEqual({ en: 'Fighter' });
    expect(pickLanguages([{ text: { en: 'Fighter', de: 'Kaempfer', fr: 'Guerrier' } }], ['de', 'en'], true)).toEqual([{ text: { de: 'Kaempfer', en: 'Fighter' } }]);
    expect(pickLanguages({ en: 'Fighter', de: '' }, ['de', 'en'])).toEqual({ en: 'Fighter' });
  });

  it('recurses into nested objects and arrays', () => {
    const value = { features: [{ key: 'second-wind', level: 1, name: { en: 'Second Wind', de: 'Zweite Luft' } }] };
    expect(pickLanguages(value, ['en'])).toEqual({ features: [{ key: 'second-wind', level: 1, name: { en: 'Second Wind' } }] });
  });

  it('leaves objects without an English text untouched', () => {
    const value = { de: 'x', fr: 'y' };
    expect(pickLanguages(value, ['en'])).toEqual(value);
  });

  it('does not treat records with non-string values as localized', () => {
    const value = { en: 'Shield', ac: 2 };
    expect(pickLanguages(value, ['de'])).toEqual(value);
  });

  it('passes primitives and null through', () => {
    expect(pickLanguages('text', ['en'])).toBe('text');
    expect(pickLanguages(3, ['en'])).toBe(3);
    expect(pickLanguages(null, ['en'])).toBeNull();
  });
});
