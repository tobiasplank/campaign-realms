/**
 * Language negotiation: Accept-Language weights and the account's choice
 * (plan 20261215_plan_system_preferences.md).
 */
import { describe, expect, it } from 'vitest';
import { localeFromAcceptLanguage, parseLocaleSetting } from '../negotiate';
import { LOCALES, resolveLocale } from '..';

const request = (acceptLanguage?: string) =>
  new Request('http://localhost/', { headers: acceptLanguage ? { 'accept-language': acceptLanguage } : {} });
const cookies = (value?: string) => ({ get: (name: string) => (name === 'preferred_locale' && value ? { value } : undefined) });

describe('localeFromAcceptLanguage', () => {
  it('takes the range with the highest weight', () => {
    expect(localeFromAcceptLanguage('en;q=0.5, de;q=0.9', LOCALES)).toBe('de');
    expect(localeFromAcceptLanguage('de-AT,de;q=0.9,en-US;q=0.8,en;q=0.7', LOCALES)).toBe('de');
    expect(localeFromAcceptLanguage('en-GB,en;q=0.9,de;q=0.8', LOCALES)).toBe('en');
  });

  it('keeps header order between equal weights', () => {
    expect(localeFromAcceptLanguage('de, en', LOCALES)).toBe('de');
    expect(localeFromAcceptLanguage('en, de', LOCALES)).toBe('en');
  });

  it('skips unsupported languages and excluded ones', () => {
    expect(localeFromAcceptLanguage('fr-FR,fr;q=0.9,de;q=0.5', LOCALES)).toBe('de');
    expect(localeFromAcceptLanguage('de;q=0, en;q=0.1', LOCALES)).toBe('en');
  });

  it('does not match a language by a substring of another tag', () => {
    // The old parser found "en" inside "ben" and "de" inside "dense"
    expect(localeFromAcceptLanguage('fr-CA, ben', LOCALES)).toBeUndefined();
    expect(localeFromAcceptLanguage('nl-BE, dense', LOCALES)).toBeUndefined();
  });

  it('answers nothing for missing, wildcard or malformed headers', () => {
    expect(localeFromAcceptLanguage(undefined, LOCALES)).toBeUndefined();
    expect(localeFromAcceptLanguage('', LOCALES)).toBeUndefined();
    expect(localeFromAcceptLanguage('*', LOCALES)).toBeUndefined();
    expect(localeFromAcceptLanguage('de;q=abc', LOCALES)).toBeUndefined();
    expect(localeFromAcceptLanguage('de;q=2', LOCALES)).toBeUndefined();
  });
});

describe('parseLocaleSetting', () => {
  it('accepts the three choices only', () => {
    expect(parseLocaleSetting('system')).toBe('system');
    expect(parseLocaleSetting('de')).toBe('de');
    expect(parseLocaleSetting('fr')).toBeUndefined();
    expect(parseLocaleSetting(1)).toBeUndefined();
  });
});

describe('resolveLocale', () => {
  it('falls back to English without any hint', () => {
    expect(resolveLocale({ request: request() })).toBe('en');
    expect(resolveLocale({ request: request('fr') })).toBe('en');
  });

  it('follows the browser for new visitors', () => {
    expect(resolveLocale({ request: request('de-DE,de;q=0.9,en;q=0.8') })).toBe('de');
  });

  it('lets the device cookie beat the browser when the account stored nothing', () => {
    expect(resolveLocale({ request: request('de'), cookies: cookies('en') })).toBe('en');
  });

  it("lets the account's choice beat cookie and browser", () => {
    expect(resolveLocale({ request: request('en'), cookies: cookies('en') }, 'de')).toBe('de');
  });

  it("follows the browser, not the device cookie, when the account chose 'system'", () => {
    expect(resolveLocale({ request: request('de'), cookies: cookies('en') }, 'system')).toBe('de');
  });
});
