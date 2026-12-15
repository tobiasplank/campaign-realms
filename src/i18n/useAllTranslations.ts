/**
 * Every dictionary for features that search in all languages (audit F-A10-5,
 * fix plan WP-25). A browser starts with only the page's language; once
 * `wanted` turns true (a search opens) the other languages load as their own
 * chunks and the list grows, so a German page still finds English names and
 * the other way round.
 */
import { useEffect, useState } from 'react';
import { getTranslations, hasTranslations, loadTranslations, LOCALES, type Locale } from './index';
import type { TranslationDictionary } from './en';

export interface LocaleDictionary {
  locale: Locale;
  dictionary: TranslationDictionary;
}

const loadedNow = (): LocaleDictionary[] => LOCALES.filter(hasTranslations).map((locale) => ({ locale, dictionary: getTranslations(locale) }));

/** The loaded dictionaries; loads the missing ones while `wanted` is true */
export function useAllTranslations(wanted: boolean): readonly LocaleDictionary[] {
  const [list, setList] = useState(loadedNow);
  const complete = list.length === LOCALES.length;
  useEffect(() => {
    if (!wanted || complete) return;
    let active = true;
    Promise.all(LOCALES.map((locale) => loadTranslations(locale)))
      .then(() => {
        if (active) setList(loadedNow());
      })
      // The search keeps working in the page's language
      .catch((err: unknown) => console.error('[i18n] Loading the other languages failed:', err));
    return () => {
      active = false;
    };
  }, [wanted, complete]);
  return list;
}
