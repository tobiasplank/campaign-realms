/**
 * Measures in the reader's language (audit WP-19, F-A6-4, [I18N-5]): rules
 * values stay in the SRD's feet, pounds, pints and gallons; German shows
 * them in metric units as the German SRD 5.2.1 does (5 ft = 1.5 m,
 * 1 lb = 0.5 kg, 1 pint = 0.5 l, 1 gallon = 4 l). The unit words live in
 * the dictionaries; only the factors are here. Islands that don't get the
 * language as a prop read it from <html lang>, which the layout sets.
 */
export type Unit = 'foot' | 'pound' | 'pint' | 'gallon';

const METRIC: Record<Unit, number> = { foot: 0.3, pound: 0.5, pint: 0.5, gallon: 4 };
const IMPERIAL: Record<Unit, number> = { foot: 1, pound: 1, pint: 1, gallon: 1 };

const pageLocale = (locale?: string): string => locale || (typeof document === 'undefined' ? 'en' : document.documentElement.lang || 'en');

const factorsFor = (locale: string): Record<Unit, number> => (locale.toLowerCase().startsWith('de') ? METRIC : IMPERIAL);

/** A rules value converted for `locale`, rounded to two decimals */
export function inUnits(value: number, unit: Unit, locale?: string): number {
  return Math.round(value * factorsFor(pageLocale(locale))[unit] * 100) / 100;
}

/** The converted value, formatted for `locale` (at most `digits` decimals) */
export function formatUnits(value: number, unit: Unit, locale?: string, digits = 2): string {
  const lang = pageLocale(locale);
  return new Intl.NumberFormat(lang, { maximumFractionDigits: digits }).format(inUnits(value, unit, lang));
}
