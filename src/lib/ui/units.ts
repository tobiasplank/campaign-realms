/**
 * Measures in the reader's units (audit WP-19, F-A6-4, [I18N-5]; campaign
 * unit system: plan 20261215_plan_campaign_units.md): rules values stay in
 * the SRD's feet, pounds, pints and gallons. Displays convert them to the
 * unit system in force: the campaign's choice (`data-units` on <html>, set
 * by the campaign layouts from `campaigns.module_settings.units`), otherwise
 * the language's (German metric as the German SRD 5.2.1: 5 ft = 1.5 m, 1 mile = 1.6 km,
 * 1 lb = 0.5 kg, 1 pint = 0.5 l, 1 gallon = 4 l; English imperial). The unit
 * words live in the dictionaries (`units.<system>.<unit>`); only the factors
 * are here. Islands that don't get the language as a prop read it from
 * <html lang>, which the layout sets.
 */
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/base';
import { formatMessage } from './format';

export type Unit = 'foot' | 'mile' | 'pound' | 'pint' | 'gallon';

export const UNIT_SYSTEMS = ['metric', 'imperial'] as const;
export type UnitSystem = (typeof UNIT_SYSTEMS)[number];

export const parseUnitSystem = (raw: unknown): UnitSystem | undefined => UNIT_SYSTEMS.find((system) => system === raw);

const FACTORS: Record<UnitSystem, Record<Unit, number>> = {
  metric: { foot: 0.3, mile: 1.6, pound: 0.5, pint: 0.5, gallon: 4 },
  imperial: { foot: 1, mile: 1, pound: 1, pint: 1, gallon: 1 },
};

const pageLocale = (locale?: string): string => locale || (typeof document === 'undefined' ? 'en' : document.documentElement.lang || 'en');

/** The unit system of a language when the campaign chose none */
export const languageUnitSystem = (locale: string): UnitSystem => (locale.toLowerCase().startsWith('de') ? 'metric' : 'imperial');

/** The unit system in force on this page: the campaign's choice, else the language's */
export function unitSystemFor(locale?: string): UnitSystem {
  const chosen = typeof document === 'undefined' ? undefined : parseUnitSystem(document.documentElement.dataset.units);
  return chosen ?? languageUnitSystem(pageLocale(locale));
}

/** A rules value converted to `system` (default: the page's), rounded to two decimals */
export function inUnits(value: number, unit: Unit, locale?: string, system: UnitSystem = unitSystemFor(locale)): number {
  return Math.round(value * FACTORS[system][unit] * 100) / 100;
}

/** The converted number, formatted for `locale` (at most `digits` decimals), without a unit word */
export function formatUnits(value: number, unit: Unit, locale?: string, digits = 2): string {
  const lang = pageLocale(locale);
  return new Intl.NumberFormat(lang, { maximumFractionDigits: digits }).format(inUnits(value, unit, lang));
}

const asLocale = (lang: string): Locale => (lang.toLowerCase().startsWith('de') ? 'de' : 'en');

/** Keeps number and unit on one line */
export const unbroken = (measure: string): string => measure.replaceAll(' ', '\u00a0');

/** The converted value with its unit word ("9 m", "30 ft."), in `locale` and the page's unit system */
export function formatMeasure(value: number, unit: Unit, locale?: string, digits = 2): string {
  const lang = pageLocale(locale);
  const system = unitSystemFor(lang);
  const number = new Intl.NumberFormat(lang, { maximumFractionDigits: digits }).format(inUnits(value, unit, lang, system));
  return formatMessage(getTranslations(asLocale(lang)).units[system][unit], { value: number });
}
