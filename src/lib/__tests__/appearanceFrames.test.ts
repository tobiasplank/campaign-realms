/**
 * Frame sets per theme (plan 20261219, phase 5): each theme has a default
 * set, a choice is kept per theme, and only valid pairs survive. The drawing
 * of the small frames is chosen the same way (plan 20261221/02, 2.1).
 */
import { describe, expect, it } from 'vitest';
import type { AstroCookies } from 'astro';
import {
  DEFAULT_APPEARANCE,
  SMALL_FRAMES,
  THEME_SMALL_FRAMES,
  appearanceToAttributes,
  frameFor,
  largeFrameFor,
  normalizeAppearance,
  parseFrames,
  parseLargeFrames,
  parseSmallFrames,
  resolveAppearance,
  serializeFrames,
  smallFrameFor,
  withFrame,
  withLargeFrame,
  withSmallFrame,
} from '../appearance';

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

describe('small frames', () => {
  it('follow the large frame until the member chooses', () => {
    expect(smallFrameFor('deep-forest', '', 'ranken')).toBe('vines');
    expect(smallFrameFor('ancient-gold', '', 'gold')).toBe('cracks');
    expect(smallFrameFor('midnight-realm', '', 'spiegel')).toBe('constellation');
    expect(smallFrameFor('amethyst-sanctum', '', 'kristall')).toBe('splinters');
    expect(smallFrameFor('deep-forest', '', 'zirkel')).toBe('compass');
    expect(smallFrameFor('deep-forest', '', 'schlicht')).toBe('plain');
  });

  it('keep a choice per theme, whatever the large frame is', () => {
    let small = withSmallFrame('', 'midnight-realm', 'frost');
    small = withSmallFrame(small, 'deep-forest', 'plain');
    expect(small).toBe('deep-forest:plain|midnight-realm:frost');
    expect(smallFrameFor('midnight-realm', small, 'schlicht')).toBe('frost');
    expect(smallFrameFor('deep-forest', small, 'ranken')).toBe('plain');
    expect(smallFrameFor('ancient-gold', small, 'gold')).toBe('cracks');
  });

  it('drop invalid pairs', () => {
    expect(parseSmallFrames('midnight-realm:frost|nowhere:moss|deep-forest:neon|broken')).toEqual({ 'midnight-realm': 'frost' });
    expect(normalizeAppearance({ smallFrames: 'midnight-realm:frost|x:y' }).smallFrames).toBe('midnight-realm:frost');
    expect(normalizeAppearance({ smallFrames: 42 }).smallFrames).toBe('');
  });

  it('offer every drawing exactly once: with its theme, or for any theme', () => {
    const themed = Object.values(THEME_SMALL_FRAMES).flat();
    expect([...themed, 'compass', 'plain'].sort()).toEqual([...SMALL_FRAMES].sort());
  });

  it('render the resolved drawing as data-small-frame', () => {
    expect(appearanceToAttributes(DEFAULT_APPEARANCE)['data-small-frame']).toBe('vines');
    const appearance = resolveAppearance(cookieJar({ 'realm-theme': 'midnight-realm', 'realm-small-frames': 'midnight-realm:ripples' }));
    expect(appearanceToAttributes(appearance)).toMatchObject({ 'data-frame': 'spiegel', 'data-small-frame': 'ripples' });
  });
});

describe('large frames', () => {
  it('follow the small frame until the member chooses', () => {
    expect(largeFrameFor('deep-forest', '', 'moss')).toBe('moss');
    expect(largeFrameFor('deep-forest', '', 'plain')).toBe('plain');
    const large = withLargeFrame('', 'deep-forest', 'classic');
    expect(largeFrameFor('deep-forest', large, 'moss')).toBe('classic');
    expect(largeFrameFor('ancient-gold', large, 'cracks')).toBe('cracks');
  });

  it('keep a choice per theme and drop invalid pairs', () => {
    expect(withLargeFrame(withLargeFrame('', 'midnight-realm', 'frost'), 'deep-forest', 'plain')).toBe('deep-forest:plain|midnight-realm:frost');
    expect(parseLargeFrames('midnight-realm:classic|nowhere:moss|deep-forest:neon|broken')).toEqual({ 'midnight-realm': 'classic' });
    expect(normalizeAppearance({ largeFrames: 42 }).largeFrames).toBe('');
  });

  it('render the resolved frame as data-large-frame', () => {
    expect(appearanceToAttributes(DEFAULT_APPEARANCE)['data-large-frame']).toBe('vines');
    const appearance = resolveAppearance(cookieJar({ 'realm-theme': 'midnight-realm', 'realm-small-frames': 'midnight-realm:ripples' }));
    expect(appearanceToAttributes(appearance)['data-large-frame']).toBe('ripples');
    expect(appearanceToAttributes({ ...appearance, largeFrames: 'midnight-realm:classic' })).toMatchObject({ 'data-frame': 'spiegel', 'data-small-frame': 'ripples', 'data-large-frame': 'classic' });
  });
});
