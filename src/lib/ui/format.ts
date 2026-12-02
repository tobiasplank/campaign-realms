/**
 * Replaces {placeholders} in a translated string on the client.
 * Mirrors the interpolation of t() in src/i18n without bundling dictionaries.
 */
export function formatMessage(template: string, params: Record<string, string | number> = {}): string {
  return template.replace(/\{(\w+)\}/g, (match, key: string) => (key in params ? String(params[key]) : match));
}
