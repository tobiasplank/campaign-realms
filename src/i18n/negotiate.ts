/**
 * Language negotiation: the stored language choice of an account and the
 * browser's Accept-Language header (plan 20261215_plan_system_preferences.md).
 * Pure functions without the dictionaries, so the middleware, the settings
 * API and tests share them.
 */

/** The language choice an account stores: follow the browser, or a fixed language */
export const LOCALE_SETTINGS = ['system', 'en', 'de'] as const;
export type LocaleSetting = (typeof LOCALE_SETTINGS)[number];

export const parseLocaleSetting = (raw: unknown): LocaleSetting | undefined =>
  LOCALE_SETTINGS.find((setting) => setting === raw);

/** More entries than any browser sends; the rest of a longer header is ignored */
const MAX_RANGES = 32;

/**
 * The best supported language of an Accept-Language header (RFC 9110:
 * ranges ordered by their `q` weight, ties in header order, `q=0` excluded,
 * `de-AT` counts as `de`). Undefined when the header names none of them,
 * so the caller's fallback decides.
 */
export function localeFromAcceptLanguage<T extends string>(header: string | null | undefined, supported: readonly T[]): T | undefined {
  if (!header) return undefined;
  const ranges: { tag: string; q: number; order: number }[] = [];
  for (const [order, part] of header.split(',').slice(0, MAX_RANGES).entries()) {
    const [rawTag, ...params] = part.trim().split(';');
    const tag = rawTag.trim().toLowerCase();
    if (!tag) continue;
    let q = 1;
    for (const param of params) {
      const [name, value] = param.trim().split('=');
      if (name.trim().toLowerCase() !== 'q') continue;
      const weight = Number(value);
      q = value !== undefined && /^\s*(0(\.\d{0,3})?|1(\.0{0,3})?)\s*$/.test(value) && Number.isFinite(weight) ? weight : -1;
    }
    if (q > 0) ranges.push({ tag, q, order });
  }
  ranges.sort((a, b) => b.q - a.q || a.order - b.order);
  for (const { tag } of ranges) {
    const primary = tag.split('-')[0];
    const match = supported.find((locale) => locale === primary);
    if (match) return match;
  }
  return undefined;
}
