/**
 * GET/POST /api/user/appearance: the appearance settings (theme, color mode,
 * fonts, motion) in cookies and, for signed-in users, the account metadata.
 */
import type { APIRoute } from 'astro';
import { createSupabaseServerClient } from '../../../lib/supabase';
import {
  APPEARANCE_COOKIE_MAX_AGE,
  APPEARANCE_FIELDS,
  normalizeAppearance,
  resolveAppearance,
  type AppearanceKey,
} from '../../../lib/appearance';
import { errorCode } from '../../../lib/api/errors';
import { readJsonOrNull } from '../../../lib/http';
import { isObject } from '../../../lib/validate';

const JSON_HEADERS = { 'Content-Type': 'application/json' };

export const GET: APIRoute = async (context) => {
  const supabase = createSupabaseServerClient(context);
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const appearance = resolveAppearance(context.cookies, user);
  return new Response(JSON.stringify({ success: true, appearance }), { status: 200, headers: JSON_HEADERS });
};

export const POST: APIRoute = async (context) => {
  const supabase = createSupabaseServerClient(context);
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  try {
    const body = await readJsonOrNull(context.request);
    if (!isObject(body)) {
      return new Response(
        JSON.stringify({ success: false, error: context.locals.t('api.invalidRequest') }),
        { status: 400, headers: JSON_HEADERS }
      );
    }
    const appearance = normalizeAppearance(body);

    // Persist every setting as a cookie so SSR renders the right attributes.
    for (const [key, field] of Object.entries(APPEARANCE_FIELDS) as [AppearanceKey, { storageKey: string }][]) {
      context.cookies.set(field.storageKey, String(appearance[key]), {
        path: '/',
        maxAge: APPEARANCE_COOKIE_MAX_AGE,
        sameSite: 'lax',
        httpOnly: false,
      });
    }

    // Signed-in users also keep their choice in the profile (user_metadata).
    if (user && !authError) {
      await supabase.auth.updateUser({
        data: {
          ...(user.user_metadata || {}),
          theme: appearance.theme,
          appearance: { ...appearance, updatedAt: new Date().toISOString() },
        },
      });
    }

    return new Response(
      JSON.stringify({ success: true, message: context.locals.t('api.appearance.updated'), appearance }),
      { status: 200, headers: JSON_HEADERS }
    );
  } catch (err) {
    console.error('[Appearance API] Unexpected error:', errorCode(err));
    return new Response(
      JSON.stringify({ success: false, error: context.locals.t('api.appearance.failed') }),
      { status: 500, headers: JSON_HEADERS }
    );
  }
};
