/**
 * Account preferences and the appearance precedence (plan
 * 20261215_plan_system_preferences.md).
 */
import { describe, expect, it } from 'vitest';
import type { AstroCookies } from 'astro';
import { readUserPreferences } from '../preferences';
import { DEFAULT_APPEARANCE, appearanceToAttributes, partialAppearance, resolveAppearance } from '../appearance';

const cookieJar = (values: Record<string, string>) => ({ get: (name: string) => (name in values ? { value: values[name] } : undefined) }) as unknown as AstroCookies;

describe('readUserPreferences', () => {
  it('reads appearance and language, dropping invalid values', () => {
    const preferences = readUserPreferences({
      theme: 'ancient-gold',
      appearance: { colorMode: 'light', density: 'tiny', updatedAt: '2026-12-15T00:00:00Z' },
      language: 'de',
      locale: 'en',
    });
    expect(preferences).toEqual({ appearance: { theme: 'dark-wood', colorMode: 'light' }, language: 'de' });
  });

  it('knows nothing for accounts that never chose', () => {
    expect(readUserPreferences({ username: 'x', locale: 'de' })).toEqual({ appearance: {} });
    expect(readUserPreferences(null)).toEqual({ appearance: {} });
    expect(readUserPreferences({ language: 'fr' })).toEqual({ appearance: {} });
  });
});

describe('partialAppearance', () => {
  it('keeps only valid settings and maps legacy values', () => {
    expect(partialAppearance({ theme: 'crimson-dungeon', reducedMotion: 'true', colorMode: 'neon' })).toEqual({ theme: 'plum', reducedMotion: true });
    // The default of before was stored with every other setting, so it is no choice
    expect(partialAppearance({ theme: 'deep-forest' })).toEqual({ theme: 'warm-coal' });
    expect(partialAppearance({ theme: 'green-forest' })).toEqual({ theme: 'green-forest' });
    expect(['ancient-gold', 'midnight-realm', 'amethyst-sanctum'].map((theme) => partialAppearance({ theme }).theme)).toEqual(['dark-wood', 'night-blue', 'plum']);
    expect(partialAppearance('dark')).toEqual({});
    expect(partialAppearance({ headingFont: 'inter' })).toEqual({ fonts: 'plain' });
    expect(partialAppearance({ headingFont: 'inter', fonts: 'book' })).toEqual({ fonts: 'book' });
    expect(partialAppearance({ headingFont: 'cinzel' })).toEqual({});
  });
});

describe('own colors', () => {
  it('gives buttons the ground tone where only two colors are stored', () => {
    expect(partialAppearance({ ownBase: '#2C4F86', ownAccent: '#e2b55c' })).toEqual({ ownBase: '#2c4f86', ownMain: '#2c4f86', ownAccent: '#e2b55c' });
    expect(partialAppearance({ ownBase: '#2c4f86', ownMain: '#7a3560' })).toEqual({ ownBase: '#2c4f86', ownMain: '#7a3560' });
    expect(resolveAppearance(cookieJar({ 'realm-own-base': '#2c4f86' })).ownMain).toBe('#2c4f86');
    expect(resolveAppearance(cookieJar({ 'realm-own-main': '#111111' }), { ownBase: '#2c4f86' }).ownMain).toBe('#2c4f86');
    expect(resolveAppearance(cookieJar({})).ownMain).toBe(DEFAULT_APPEARANCE.ownMain);
  });
});

describe('resolveAppearance', () => {
  it('follows the device color scheme for new visitors, dark on the server', () => {
    const appearance = resolveAppearance(cookieJar({}));
    expect(appearance).toEqual(DEFAULT_APPEARANCE);
    expect(appearance.colorMode).toBe('system');
    expect(appearanceToAttributes(appearance)['data-mode']).toBe('dark');
  });

  it("lets the account's stored settings beat the device cookie", () => {
    const appearance = resolveAppearance(cookieJar({ 'realm-theme': 'night-blue', 'realm-color-mode': 'dark', 'realm-density': 'compact' }), { colorMode: 'light', theme: 'plum' });
    expect(appearance.colorMode).toBe('light');
    expect(appearance.theme).toBe('plum');
    // Settings the account never stored still come from the device
    expect(appearance.density).toBe('compact');
    expect(resolveAppearance(cookieJar({ 'realm-font': 'inter' })).fonts).toBe('plain');
  });
});
