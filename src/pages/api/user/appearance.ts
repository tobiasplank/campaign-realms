/**
 * GET/POST /api/user/appearance: the appearance settings (theme, color mode,
 * fonts, motion) in cookies and, for signed-in users, the account metadata,
 * which wins on every device (plan 20261215_plan_system_preferences.md).
 */
import type { APIRoute } from 'astro';
import { createSupabaseServerClient } from '../../../lib/supabase';
import {
  APPEARANCE_COOKIE_MAX_AGE,
  APPEARANCE_FIELDS,
  PAST_APPEARANCE_KEYS,
  normalizeAppearance,
  resolveAppearance,
  type AppearanceKey,
} from '../../../lib/appearance';
import { errorCode, logApiError } from '../../../lib/api/errors';
import { readJsonObject } from '../../../lib/http';
import { ownMailColors } from '../../../lib/mail/colors';
import { readUserPreferences } from '../../../lib/preferences';

const APPEARANCE_KEYS = Object.keys(APPEARANCE_FIELDS) as AppearanceKey[];
/** Pages opened before a setting went away still send it; it is dropped */
const ACCEPTED_KEYS = [...APPEARANCE_KEYS, ...PAST_APPEARANCE_KEYS];

const JSON_HEADERS = { 'Content-Type': 'application/json' };

export const GET: APIRoute = async (context) => {
  const supabase = createSupabaseServerClient(context);
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const appearance = resolveAppearance(context.cookies, readUserPreferences(user?.user_metadata).appearance);
  return new Response(JSON.stringify({ success: true, appearance }), { status: 200, headers: JSON_HEADERS });
};

export const POST: APIRoute = async (context) => {
  const supabase = createSupabaseServerClient(context);
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  try {
    const body = await readJsonObject(context.request, ACCEPTED_KEYS);
    if (!body.ok) {
      return new Response(
        JSON.stringify({ success: false, error: context.locals.t('api.invalidRequest') }),
        { status: body.status, headers: JSON_HEADERS }
      );
    }
    // A page opened before a setting existed doesn't send it: the stored choice stays
    const appearance = normalizeAppearance({ ...resolveAppearance(context.cookies, readUserPreferences(user?.user_metadata).appearance), ...body.value });

    // Persist every setting as a cookie so SSR renders the right attributes.
    for (const [key, field] of Object.entries(APPEARANCE_FIELDS) as [AppearanceKey, { storageKey: string }][]) {
      context.cookies.set(field.storageKey, String(appearance[key]), {
        path: '/',
        maxAge: APPEARANCE_COOKIE_MAX_AGE,
        sameSite: 'lax',
        httpOnly: false,
      });
    }

    // Signed-in users keep their choice in the account, so every device follows it
    // (GoTrue merges the given keys into user_metadata).
    if (user && !authError) {
      const { error } = await supabase.auth.updateUser({
        data: {
          theme: appearance.theme,
          appearance: { ...appearance, updatedAt: new Date().toISOString() },
          // The sign-in service's mails can't compute them (src/lib/mail/authTemplates.ts); null takes them out again
          mailColors: appearance.theme === 'own' ? ownMailColors(appearance) : null,
        },
      });
      if (error) {
        logApiError('Appearance API', 'Saving to the account failed', error);
        return new Response(
          JSON.stringify({ success: false, error: context.locals.t('api.appearance.failed') }),
          { status: 500, headers: JSON_HEADERS }
        );
      }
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
