/** Fields of an item's sheet use read as words, weights with their unit */
import { describe, expect, it } from 'vitest';
import { loadTranslations } from '../../../i18n';
import { fieldLabel, weightText } from '../fieldLabels';

describe('labels of content fields', () => {
  it('names the use of an item in the language of the page', async () => {
    expect(fieldLabel(['data', 'use', 'category'], await loadTranslations('de'))).toBe('Verwendung › Kategorie');
    expect(fieldLabel(['data', 'use', 'light', 'hours'], await loadTranslations('en'))).toBe('Use › Light › Hours');
  });

  it('gives weights their unit and leaves other fields alone', async () => {
    await Promise.all([loadTranslations('de'), loadTranslations('en')]);
    expect(weightText(3, ['data', 'weight'], 'en')).toMatch(/^3\slb/);
    expect(weightText(3, ['data', 'weight'], 'de')).toMatch(/^1,5\skg/);
    expect(weightText('heavy', ['appearance', 'weight'], 'en')).toBeNull();
    expect(weightText(3, ['data', 'cost'], 'en')).toBeNull();
  });
});
