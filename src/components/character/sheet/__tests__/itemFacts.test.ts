import { describe, expect, it } from 'vitest';
import { loadTranslations } from '../../../../i18n';
import { defaultCurrencyBook } from '../../../../lib/campaign/currency';
import { srd } from '../../../../lib/rules/srd521/__tests__/fixtures';
import { createRulesLabels } from '../../labels';
import { itemFacts } from '../itemFacts';

const factsOf = async (slug: string, lang: 'de' | 'en') => {
  const dictionary = await loadTranslations(lang);
  const rules = srd.get('item', `srd:item:${slug}`);
  if (!rules) throw new Error(slug);
  return new Map(itemFacts(rules, { labels: createRulesLabels(dictionary, lang, srd), book: defaultCurrencyBook(), dictionary, lang }));
};

describe('facts of an item', () => {
  it('writes dice with the letter of the language', async () => {
    expect((await factsOf('potion-of-healing', 'de')).get('Nutzung')).toContain('2W4+2');
    expect((await factsOf('potion-of-healing', 'en')).get('Use')).toContain('2d4+2');
  });

  it('calls only mundane gear without rules use roleplay, and names no weight of zero', async () => {
    const magic = await factsOf('flame-tongue', 'en');
    expect(magic.has('Use')).toBe(false);
    expect(magic.has('Weight each')).toBe(false);
    expect((await factsOf('book', 'en')).has('Use')).toBe(true);
  });
});
