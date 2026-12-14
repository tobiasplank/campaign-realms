/** Names and descriptions of the repair material package in every language, from the dictionaries */
import { getTranslations, LOCALES } from '../../i18n';
import type { MaterialTexts } from './materials';

export const materialTexts = (): Record<string, MaterialTexts> => Object.fromEntries(LOCALES.map((locale) => [locale, getTranslations(locale).itemConditions.materialPack]));
