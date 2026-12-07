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

export function resolveLocale(context?: { request?: Request; cookies?: any; locals?: any }): Locale {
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
  } catch {}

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
  } catch {}

  return defaultLocale;
}

export function getTranslations(locale: Locale = defaultLocale): TranslationDictionary {
  return dictionaries[locale] || dictionaries[defaultLocale];
}

export function t(
  path: string,
  params?: Record<string, string | number>,
  locale: Locale = defaultLocale
): string {
  const dict = getTranslations(locale);
  const keys = path.split(".");
  let current: any = dict;

  for (const key of keys) {
    if (current && typeof current === "object" && key in current) {
      current = current[key];
    } else {
      return path;
    }
  }

  if (typeof current !== "string") {
    return path;
  }

  let text = current;
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      text = text.replace(new RegExp(`\\{${k}\\}`, "g"), String(v));
    }
  }

  return text;
}
