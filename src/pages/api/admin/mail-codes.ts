/**
 * POST /api/admin/mail-codes: the switch for days on which no mail gets out
 * (src/lib/auth/mailPause.ts). Starting a pause needs a fresh code of the
 * admin's app, whatever the session has shown; ending one early does not.
 * The database writes switch and log entry together.
 */
import type { APIRoute } from 'astro';
import { adminRequest } from '../../../lib/auth/admin';
import { IN_SETTINGS, takeGuess } from '../../../lib/auth/guessLimit';
import { isUnclear } from '../../../lib/auth/sessionEnd';
import { getClientIp } from '../../../lib/audit';
import { apiError, errorCode } from '../../../lib/api/errors';
import { json, readTextFields } from '../../../lib/http';
import { createSupabaseServerClient } from '../../../lib/supabase';

export const POST: APIRoute = async (context) => {
  const gate = await adminRequest(context.locals);
  if (!gate.ok) return gate.response;
  const { db, userId, locale } = gate;
  const body = await readTextFields(context.request, ['action', 'code'], 200);
  if (!body || (body.action !== 'start' && body.action !== 'end')) return apiError(locale, 'api.invalidRequest', 400);

  if (body.action === 'start') {
    const code = body.code.trim();
    if (!/^\d{6}$/.test(code)) return apiError(locale, 'api.mfa.codeInvalid', 400);
    const guess = takeGuess('code', userId, IN_SETTINGS);
    if (guess.refused) return apiError(locale, 'auth.errors.tooManyCodes', 429);
    const { mfa } = createSupabaseServerClient(context).auth;
    const { data: factors, error: listError } = await mfa.listFactors();
    const factor = factors?.totp.find((entry) => entry.status === 'verified');
    const error = factor ? (await mfa.challengeAndVerify({ factorId: factor.id, code })).error : listError;
    if (listError || !factor || isUnclear(error)) {
      guess.unchecked();
      return apiError(locale, 'api.serverError', 503);
    }
    if (error) return apiError(locale, 'api.mfa.codeInvalid', 400);
    guess.right();
  }

  const { data: endsAt, error } = await db.rpc('pause_mail_codes', { p_admin_id: userId, p_on: body.action === 'start', p_ip_address: getClientIp(context.request) ?? undefined });
  if (error) {
    console.error('[admin] Switching the mail codes failed:', errorCode(error));
    return apiError(locale, 'api.admin.saveFailed', 500);
  }
  return json({ success: true, endsAt });
};
