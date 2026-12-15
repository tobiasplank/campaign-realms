/**
 * Localization core ([I18N-4]): locale resolution per request, the typed
 * dictionaries and `translate` / `translator`, which throw on unknown keys
 * in development and tests.
 */
import { en, type TranslationDictionary } from "./en";
import { de } from "./de";

export type Locale = "en" | "de";

const dictionaries: Record<Locale, TranslationDictionary> = {
  en,
  de,
};

export const defaultLocale: Locale = "en";

/** Every language with a dictionary */
export const LOCALES: readonly Locale[] = ["en", "de"];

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

export function getTranslations(locale: Locale): TranslationDictionary {
  return dictionaries[locale] || dictionaries[defaultLocale];
}

export type TranslationParams = Record<string, string | number>;

/** A translator bound to one language (`Astro.locals.t`, `context.locals.t`) */
export type Translator = (path: string, params?: TranslationParams) => string;

function lookup(dict: TranslationDictionary, path: string): string | null {
  let current: unknown = dict;
  for (const key of path.split(".")) {
    if (typeof current !== "object" || current === null || !(key in current)) return null;
    current = (current as Record<string, unknown>)[key];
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
