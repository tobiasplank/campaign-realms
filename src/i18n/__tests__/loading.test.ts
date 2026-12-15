/* Dictionaries as separate chunks (audit F-A10-5, fix plan WP-25) */
import { describe, expect, it } from 'vitest';
import { getTranslations, hasTranslations, loadTranslations, LOCALES } from '../index';
import { materialTexts } from '../../lib/items/materialTexts';

describe('dictionary loading', () => {
  it('starts with every language outside the browser', () => {
    for (const locale of LOCALES) expect(hasTranslations(locale)).toBe(true);
  });

  it('answers the loaded dictionary on later loads', async () => {
    for (const locale of LOCALES) expect(await loadTranslations(locale)).toBe(getTranslations(locale));
  });

  it('builds the material package texts in every language', async () => {
    const texts = await materialTexts();
    expect(Object.keys(texts)).toEqual([...LOCALES]);
    expect(texts.de).not.toEqual(texts.en);
  });
});
