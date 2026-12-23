/**
 * Which texts are loaded ([I18N-4]; fix plan
 * documentation/20261223_audit_2a_fixplan.md, S8). The server and tests hold
 * every dictionary from the start (`index.ts`). A browser loads the parts its
 * components import (`parts/<part>.ts`), in the page's language, before any
 * of them renders; a feature that needs another language gets the same parts
 * in it (`loadTranslations`), also those that come later.
 */
import type { TranslationDictionary } from './en';

export type Locale = 'en' | 'de';

export const defaultLocale: Locale = 'en';

/** Every language with a dictionary */
export const LOCALES: readonly Locale[] = ['en', 'de'];

export const isLocale = (value: unknown): value is Locale => value === 'en' || value === 'de';

/** Whether this runs where the texts come part by part */
export const inBrowser = !import.meta.env.SSR && import.meta.env.MODE !== 'test' && typeof document !== 'undefined';

/** The language of the page this browser shows */
export const pageLocale = (): Locale => (inBrowser && isLocale(document.documentElement.lang) ? document.documentElement.lang : defaultLocale);

type PartLoaders = Record<Locale, () => Promise<{ texts: Partial<TranslationDictionary> }>>;

const dictionaries: Partial<Record<Locale, TranslationDictionary>> = {};
const parts = new Map<string, PartLoaders>();
const pending = new Map<string, Promise<void>>();
/** Languages this page uses; every later part loads in each of them */
const wanted = new Set<Locale>();
/** Languages whose parts were all there at some point */
const ready = new Set<Locale>();

/** A dictionary that names the part a component forgot to import, instead of failing somewhere later */
function strict(locale: Locale): TranslationDictionary {
  // The type is complete; which parts are there is what the proxy and areas.test.ts watch
  const filled = {} as TranslationDictionary;
  if (!import.meta.env.DEV) return filled;
  return new Proxy(filled, {
    get(target, area, receiver) {
      if (typeof area === 'string' && !(area in target) && !['$$typeof', 'toJSON', 'then'].includes(area)) {
        throw new Error(`[i18n] Texts not loaded: ${area} (${locale}). Import its part from src/i18n/parts/ where it is read.`);
      }
      return Reflect.get(target, area, receiver) as unknown;
    },
  });
}

function fetchPart(locale: Locale, name: string, loaders: PartLoaders): Promise<void> {
  const key = `${locale}/${name}`;
  let request = pending.get(key);
  if (!request) {
    request = loaders[locale]().then(
      ({ texts }) => {
        Object.assign((dictionaries[locale] ??= strict(locale)), texts);
      },
      (err: unknown) => {
        pending.delete(key);
        throw err;
      },
    );
    pending.set(key, request);
  }
  return request;
}

/** Called by `parts/<part>.ts`: the texts are there before the importing module runs */
export async function loadPart(name: string, loaders: PartLoaders): Promise<void> {
  if (!inBrowser) return;
  parts.set(name, loaders);
  wanted.add(pageLocale());
  await Promise.all([...wanted].map((locale) => fetchPart(locale, name, loaders)));
}

/** The texts of a language: every part on the server, in browsers the parts this page uses */
export async function loadLocale(locale: Locale): Promise<TranslationDictionary> {
  if (inBrowser) {
    wanted.add(locale);
    await Promise.all([...parts].map(([name, loaders]) => fetchPart(locale, name, loaders)));
  }
  ready.add(locale);
  return (dictionaries[locale] ??= strict(locale));
}

export const isLoaded = (locale: Locale): boolean => ready.has(locale) || (inBrowser && locale === pageLocale());

/** Null until something of the language was loaded */
export const loadedDictionary = (locale: Locale): TranslationDictionary | null => dictionaries[locale] ?? null;

/** The server and tests: the whole dictionary at once */
export function setDictionary(locale: Locale, dictionary: TranslationDictionary): void {
  dictionaries[locale] = dictionary;
  ready.add(locale);
}
