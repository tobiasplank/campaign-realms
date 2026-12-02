import type { APIRoute } from 'astro';
import { createSupabaseServerClient } from '../../../lib/supabase';

export const VALID_THEMES = [
  'deep-forest',
  'ancient-gold',
  'midnight-realm',
  'crimson-dungeon',
] as const;

export type RealmTheme = (typeof VALID_THEMES)[number];

export const VALID_AMBIENT_GLOWS = ['rich', 'subtle', 'none'] as const;
export type AmbientGlowSetting = (typeof VALID_AMBIENT_GLOWS)[number];

export const VALID_HEADING_FONTS = ['serif', 'sans'] as const;
export type HeadingFontSetting = (typeof VALID_HEADING_FONTS)[number];

export const VALID_DENSITIES = ['comfortable', 'compact'] as const;
export type DensitySetting = (typeof VALID_DENSITIES)[number];

export interface UserAppearanceSettings {
  theme: RealmTheme;
  ambientGlow: AmbientGlowSetting;
  headingFont: HeadingFontSetting;
  density: DensitySetting;
  reducedMotion: boolean;
  updatedAt?: string;
}

export const DEFAULT_APPEARANCE: UserAppearanceSettings = {
  theme: 'deep-forest',
  ambientGlow: 'rich',
  headingFont: 'serif',
  density: 'comfortable',
  reducedMotion: false,
};

export const GET: APIRoute = async (context) => {
  const supabase = createSupabaseServerClient(context);
  const {
    data: { user: currentUser },
  } = await supabase.auth.getUser();

  const userAppearance = currentUser?.user_metadata?.appearance || {};

  const appearance: UserAppearanceSettings = {
    theme: VALID_THEMES.includes(userAppearance.theme)
      ? userAppearance.theme
      : (context.cookies.get('realm-theme')?.value as RealmTheme) || DEFAULT_APPEARANCE.theme,
    ambientGlow: VALID_AMBIENT_GLOWS.includes(userAppearance.ambientGlow)
      ? userAppearance.ambientGlow
      : (context.cookies.get('realm-ambient')?.value as AmbientGlowSetting) || DEFAULT_APPEARANCE.ambientGlow,
    headingFont: VALID_HEADING_FONTS.includes(userAppearance.headingFont)
      ? userAppearance.headingFont
      : (context.cookies.get('realm-font')?.value as HeadingFontSetting) || DEFAULT_APPEARANCE.headingFont,
    density: VALID_DENSITIES.includes(userAppearance.density)
      ? userAppearance.density
      : (context.cookies.get('realm-density')?.value as DensitySetting) || DEFAULT_APPEARANCE.density,
    reducedMotion:
      typeof userAppearance.reducedMotion === 'boolean'
        ? userAppearance.reducedMotion
        : context.cookies.get('realm-reduced-motion')?.value === 'true',
  };

  return new Response(JSON.stringify({ success: true, appearance }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
};

export const POST: APIRoute = async (context) => {
  const supabase = createSupabaseServerClient(context);

  const {
    data: { user: currentUser },
    error: authError,
  } = await supabase.auth.getUser();

  try {
    const body = await context.request.json();
    const { theme, ambientGlow, headingFont, density, reducedMotion } = body;

    const validatedTheme: RealmTheme = VALID_THEMES.includes(theme)
      ? theme
      : DEFAULT_APPEARANCE.theme;

    const validatedAmbient: AmbientGlowSetting = VALID_AMBIENT_GLOWS.includes(ambientGlow)
      ? ambientGlow
      : DEFAULT_APPEARANCE.ambientGlow;

    const validatedFont: HeadingFontSetting = VALID_HEADING_FONTS.includes(headingFont)
      ? headingFont
      : DEFAULT_APPEARANCE.headingFont;

    const validatedDensity: DensitySetting = VALID_DENSITIES.includes(density)
      ? density
      : DEFAULT_APPEARANCE.density;

    const validatedReducedMotion = Boolean(reducedMotion);

    const appearance: UserAppearanceSettings = {
      theme: validatedTheme,
      ambientGlow: validatedAmbient,
      headingFont: validatedFont,
      density: validatedDensity,
      reducedMotion: validatedReducedMotion,
      updatedAt: new Date().toISOString(),
    };

    // Set persistent cookies for SSR
    const cookieOptions = {
      path: '/',
      maxAge: 60 * 60 * 24 * 365, // 1 year
      sameSite: 'lax' as const,
      httpOnly: false,
    };

    context.cookies.set('realm-theme', validatedTheme, cookieOptions);
    context.cookies.set('realm-ambient', validatedAmbient, cookieOptions);
    context.cookies.set('realm-font', validatedFont, cookieOptions);
    context.cookies.set('realm-density', validatedDensity, cookieOptions);
    context.cookies.set('realm-reduced-motion', String(validatedReducedMotion), cookieOptions);

    // If authenticated, persist to user_metadata
    if (currentUser && !authError) {
      const existingMetadata = currentUser.user_metadata || {};
      await supabase.auth.updateUser({
        data: {
          ...existingMetadata,
          theme: validatedTheme,
          appearance,
        },
      });
    }

    return new Response(
      JSON.stringify({
        success: true,
        message: 'Appearance settings updated successfully.',
        appearance,
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  } catch (err: any) {
    console.error('[Appearance API] Unexpected error:', err);
    return new Response(
      JSON.stringify({
        success: false,
        error: err?.message || 'Failed to update appearance settings.',
      }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
};
