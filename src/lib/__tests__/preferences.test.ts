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
    expect(preferences).toEqual({ appearance: { theme: 'ancient-gold', colorMode: 'light' }, language: 'de' });
  });

  it('knows nothing for accounts that never chose', () => {
    expect(readUserPreferences({ username: 'x', locale: 'de' })).toEqual({ appearance: {} });
    expect(readUserPreferences(null)).toEqual({ appearance: {} });
    expect(readUserPreferences({ language: 'fr' })).toEqual({ appearance: {} });
  });
});

describe('partialAppearance', () => {
  it('keeps only valid settings and maps legacy values', () => {
    expect(partialAppearance({ theme: 'crimson-dungeon', reducedMotion: 'true', colorMode: 'neon' })).toEqual({ theme: 'amethyst-sanctum', reducedMotion: true });
    // The default of before was stored with every other setting, so it is no choice
    expect(partialAppearance({ theme: 'deep-forest' })).toEqual({ theme: 'warm-coal' });
    expect(partialAppearance({ theme: 'green-forest' })).toEqual({ theme: 'green-forest' });
    expect(partialAppearance('dark')).toEqual({});
    expect(partialAppearance({ headingFont: 'inter' })).toEqual({ fonts: 'plain' });
    expect(partialAppearance({ headingFont: 'inter', fonts: 'book' })).toEqual({ fonts: 'book' });
    expect(partialAppearance({ headingFont: 'cinzel' })).toEqual({});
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
    const appearance = resolveAppearance(cookieJar({ 'realm-theme': 'midnight-realm', 'realm-color-mode': 'dark', 'realm-density': 'compact' }), { colorMode: 'light', theme: 'ancient-gold' });
    expect(appearance.colorMode).toBe('light');
    expect(appearance.theme).toBe('ancient-gold');
    // Settings the account never stored still come from the device
    expect(appearance.density).toBe('compact');
    expect(resolveAppearance(cookieJar({ 'realm-font': 'inter' })).fonts).toBe('plain');
  });
});
