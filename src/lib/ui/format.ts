/**
 * Replaces {placeholders} in a translated string on the client.
 * Mirrors the interpolation of t() in src/i18n without bundling dictionaries.
 */
export function formatMessage(template: string, params: Record<string, string | number> = {}): string {
  return template.replace(/\{(\w+)\}/g, (match, key: string) => (key in params ? String(params[key]) : match));
}

/** A text with a number in its singular or plural form */
export const formatCount = (forms: { one: string; other: string }, count: number, locale: string): string =>
  formatMessage(new Intl.PluralRules(locale).select(count) === 'one' ? forms.one : forms.other, { count });
