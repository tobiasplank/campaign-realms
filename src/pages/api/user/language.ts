/**
 * POST /api/user/language: the language choice ('system', 'en', 'de').
 * Signed-in users keep it in the account, so every device follows it; the
 * cookie keeps a fixed language on this device for visits signed out
 * Before the second factor only this device changes, not the account
 * (plan 20261215_plan_system_preferences.md).
 */
import type { APIRoute } from 'astro';
import { LOCALE_COOKIE, LOCALE_COOKIE_MAX_AGE, resolveLocale } from '../../../i18n';
import { parseLocaleSetting } from '../../../i18n/negotiate';
import { logApiError } from '../../../lib/api/errors';
import { isConfirmed } from '../../../lib/auth/mfaGate';
import { json, readJsonObject } from '../../../lib/http';

export const POST: APIRoute = async (context) => {
  const { locals, cookies } = context;
  const body = await readJsonObject(context.request, ['language']);
  const language = body.ok ? parseLocaleSetting(body.value.language) : undefined;
  if (!language) return json({ success: false, error: locals.t('api.invalidRequest') }, body.ok ? 400 : body.status);

  if (language === 'system') cookies.delete(LOCALE_COOKIE, { path: '/' });
  else cookies.set(LOCALE_COOKIE, language, { path: '/', maxAge: LOCALE_COOKIE_MAX_AGE, sameSite: 'lax', httpOnly: false });

  if (locals.user && locals.assurance && isConfirmed(locals.assurance)) {
    // `locale` picks the language of auth mails: the fixed choice, or the browser's language now
    const locale = language === 'system' ? resolveLocale({ request: context.request }) : language;
    const { error } = await locals.supabase.auth.updateUser({ data: { language, locale } });
    if (error) {
      logApiError('Language API', 'Saving to the account failed', error);
      return json({ success: false, error: locals.t('api.language.failed') }, 500);
    }
  }
  return json({ success: true });
};
