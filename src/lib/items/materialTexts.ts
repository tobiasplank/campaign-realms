/**
 * Names and descriptions of the repair material package in every language,
 * from the dictionaries (item conditions, house rule). The package is stored
 * with all languages, so the other dictionaries load here on demand (audit
 * F-A10-5, fix plan WP-25).
 */
import { loadTranslations, LOCALES } from '../../i18n';
import '../../i18n/parts/items';
import type { MaterialTexts } from './materials';

export async function materialTexts(): Promise<Record<string, MaterialTexts>> {
  const dictionaries = await Promise.all(LOCALES.map((locale) => loadTranslations(locale)));
  return Object.fromEntries(LOCALES.map((locale, index) => [locale, dictionaries[index].itemConditions.materialPack]));
}
