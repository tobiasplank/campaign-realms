/**
 * Frame sets per theme (plan 20261219, phase 5): each theme has a default
 * set, a choice is kept per theme, and only valid pairs survive.
 */
import { describe, expect, it } from 'vitest';
import type { AstroCookies } from 'astro';
import { DEFAULT_APPEARANCE, appearanceToAttributes, frameFor, normalizeAppearance, parseFrames, resolveAppearance, serializeFrames, withFrame } from '../appearance';

const cookieJar = (values: Record<string, string>) => ({ get: (name: string) => (name in values ? { value: values[name] } : undefined) }) as unknown as AstroCookies;

describe('frame sets', () => {
  it("uses each theme's default set without a choice", () => {
    expect(frameFor('deep-forest', '')).toBe('ranken');
    expect(frameFor('ancient-gold', '')).toBe('gold');
    expect(frameFor('midnight-realm', '')).toBe('spiegel');
    expect(frameFor('amethyst-sanctum', '')).toBe('kristall');
  });

  it('keeps a choice per theme', () => {
    let frames = withFrame('', 'midnight-realm', 'zirkel');
    frames = withFrame(frames, 'deep-forest', 'schlicht');
    expect(frameFor('midnight-realm', frames)).toBe('zirkel');
    expect(frameFor('deep-forest', frames)).toBe('schlicht');
    expect(frameFor('ancient-gold', frames)).toBe('gold');
    // Back to the default: nothing left to store for that theme
    expect(withFrame(frames, 'midnight-realm', 'spiegel')).toBe('deep-forest:schlicht');
  });

  it('drops invalid pairs and stores a canonical, cookie-safe form', () => {
    expect(parseFrames('midnight-realm:zirkel|nowhere:gold|deep-forest:neon|broken')).toEqual({ 'midnight-realm': 'zirkel' });
    expect(serializeFrames({ 'midnight-realm': 'zirkel', 'deep-forest': 'kristall' })).toBe('deep-forest:kristall|midnight-realm:zirkel');
    expect(normalizeAppearance({ frames: 'midnight-realm:zirkel|x:y' }).frames).toBe('midnight-realm:zirkel');
    expect(normalizeAppearance({ frames: 42 }).frames).toBe('');
  });

  it('renders the resolved set as data-frame', () => {
    expect(appearanceToAttributes(DEFAULT_APPEARANCE)['data-frame']).toBe('ranken');
    const appearance = resolveAppearance(cookieJar({ 'realm-theme': 'midnight-realm', 'realm-frames': 'midnight-realm:kristall' }));
    expect(appearanceToAttributes(appearance)).toMatchObject({ 'data-theme': 'midnight-realm', 'data-frames': 'midnight-realm:kristall', 'data-frame': 'kristall' });
  });
});
