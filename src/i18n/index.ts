/**
 * Localization core ([I18N-4]): locale resolution per request, the typed
 * dictionaries and `translate` / `translator`, which throw on unknown keys
 * in development and tests.
 *
 * Each dictionary is its own chunk (audit F-A10-5, fix plan WP-25). The
 * server and tests load every language; a browser loads only the page's
 * language (`<html lang>`) before any island renders, so `getTranslations`
 * stays synchronous and hydration sees the same texts as the server.
 * Features that search or store texts in every language load the others on
 * demand (`loadTranslations`, `useAllTranslations`).
 */
import type { TranslationDictionary } from "./en";
import { isObject } from '../lib/validate';

export type Locale = "en" | "de";

export const defaultLocale: Locale = "en";

/** Every language with a dictionary */
export const LOCALES: readonly Locale[] = ["en", "de"];

const isLocale = (value: unknown): value is Locale => value === "en" || value === "de";

const LOADERS: Record<Locale, () => Promise<TranslationDictionary>> = {
  en: () => import("./en").then((module) => module.en),
  de: () => import("./de").then((module) => module.de),
};

const dictionaries: Partial<Record<Locale, TranslationDictionary>> = {};
const pending = new Map<Locale, Promise<TranslationDictionary>>();

/** Loads one dictionary once; later calls share the same request */
export function loadTranslations(locale: Locale): Promise<TranslationDictionary> {
  const loaded = dictionaries[locale];
  if (loaded) return Promise.resolve(loaded);
  let request = pending.get(locale);
  if (!request) {
    request = LOADERS[locale]().then((dictionary) => {
      dictionaries[locale] = dictionary;
      return dictionary;
    });
    pending.set(locale, request);
  }
  return request;
}

/** Whether `getTranslations(locale)` can answer now */
export const hasTranslations = (locale: Locale): boolean => dictionaries[locale] !== undefined;

/** The languages a browser page starts with: only its own; everything elsewhere */
function startLocales(): readonly Locale[] {
  if (import.meta.env.SSR || import.meta.env.MODE === "test" || typeof document === "undefined") return LOCALES;
  const lang = document.documentElement.lang;
  return [isLocale(lang) ? lang : defaultLocale];
}

await Promise.all(startLocales().map((locale) => loadTranslations(locale)));

/** The parts of an Astro context the language comes from */
interface LocaleContext {
  request?: Request;
  cookies?: { get(name: string): { value: string } | undefined };
  locals?: { locale?: unknown };
}

export function resolveLocale(context?: LocaleContext): Locale {
  // 1. Check locals
  if (context?.locals?.locale && (context.locals.locale === "de" || context.locals.locale === "en")) {
    return context.locals.locale;
  }

  // 2. Cookie 'preferred_locale'
  try {
    const cookieVal = context?.cookies?.get?.("preferred_locale")?.value;
    if (cookieVal === "de" || cookieVal === "en") {
      return cookieVal;
    }
  } catch {
    // No cookies in this context (prerendering): the header decides
  }

  // 3. Accept-Language header
  try {
    const acceptHeader = context?.request?.headers?.get?.("accept-language");
    if (acceptHeader) {
      const lower = acceptHeader.toLowerCase();
      const deIndex = lower.indexOf("de");
      const enIndex = lower.indexOf("en");
      if (deIndex !== -1 && (enIndex === -1 || deIndex < enIndex)) {
        return "de";
      }
      if (enIndex !== -1 && (deIndex === -1 || enIndex < deIndex)) {
        return "en";
      }
    }
  } catch {
    // No request headers in this context: the default language applies
  }

  return defaultLocale;
}

/**
 * The dictionary of a loaded language. In the browser only the page's
 * language is loaded at start; asking for another one before
 * `loadTranslations` finished is a programming error ([I18N-4]: never an
 * English fallback for a known language).
 */
export function getTranslations(locale: Locale): TranslationDictionary {
  const dictionary = dictionaries[isLocale(locale) ? locale : defaultLocale];
  if (!dictionary) throw new Error(`[i18n] Dictionary not loaded: ${locale}`);
  return dictionary;
}

export type TranslationParams = Record<string, string | number>;

/** A translator bound to one language (`Astro.locals.t`, `context.locals.t`) */
export type Translator = (path: string, params?: TranslationParams) => string;

function lookup(dict: TranslationDictionary, path: string): string | null {
  let current: unknown = dict;
  for (const key of path.split(".")) {
    if (!isObject(current) || !(key in current)) return null;
    current = current[key];
  }
  return typeof current === "string" ? current : null;
}

/**
 * The text at a dictionary path in the given language, with `{name}`
 * placeholders filled (audit WP-06, F-A6-15). The language is required:
 * server code passes the request's locale, never a default. An unknown path
 * throws in development and tests; in production it logs a code and shows
 * the path, so a page still renders.
 */
export function translate(locale: Locale, path: string, params?: TranslationParams): string {
  const text = lookup(getTranslations(locale), path);
  if (text === null) {
    if (import.meta.env.DEV) throw new Error(`[i18n] Unknown key: ${path}`);
    console.error("[i18n] Unknown key:", path);
    return path;
  }
  if (!params) return text;
  return Object.entries(params).reduce((result, [key, value]) => result.replaceAll(`{${key}}`, String(value)), text);
}

/** A translator for one language; the middleware puts one on `locals.t` */
export const translator = (locale: Locale): Translator => (path, params) => translate(locale, path, params);
