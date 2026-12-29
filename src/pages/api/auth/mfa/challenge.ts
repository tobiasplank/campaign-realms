/**
 * POST /api/auth/mfa/challenge: the second factor. Takes the code of a mail,
 * an app's code or a one-time recovery code and then hands out the session
 * that waited for it (src/lib/auth/signInAttempt.ts). Members whose session
 * is open but lacks the app's code (remembered device, app set up elsewhere)
 * raise it here too. `remember` spares this device the code for 30 days.
 */
import type { APIContext, APIRoute } from 'astro';
import type { User } from '@supabase/supabase-js';
import { createSupabaseAnonClient, createSupabaseServerClient, createSupabaseServiceClient } from '../../../../lib/supabase';
import { isUnclear } from '../../../../lib/auth/sessionEnd';
import { claimRecoveryCode, removeFactors } from '../../../../lib/mfa/recoveryServer';
import { noteSignIn } from '../../../../lib/auth/devices';
import { takeGuess, visitorOf } from '../../../../lib/auth/guessLimit';
import { confirmSession, sessionIdOf, type ConfirmedBy } from '../../../../lib/auth/confirmedSessions';
import { enterSession, finishAttempt, forgetSecret, openAttempt, tryCode, tryMessage, type OpenAttempt } from '../../../../lib/auth/signInAttempt';
import { readCode, type SessionTokens } from '../../../../lib/auth/signInCode';
import { forgetTrust, trustDevice, type DeviceKind, type Factor } from '../../../../lib/auth/trustedDevices';
import { sendSecurityMail } from '../../../../lib/mail/security';
import { json, readTextFields, safeRedirectPath } from '../../../../lib/http';
import { apiError, errorCode } from '../../../../lib/api/errors';

interface Wish {
  code: string;
  recovery: boolean;
  redirect: string;
  remember: boolean;
  kind: DeviceKind;
}

/** `restart`: no code helps any more, the page goes back to the password */
const refused = (error: string, status: number, restart = false): Response => json({ success: false, error, ...(restart ? { restart: true } : {}) }, status);

export const POST: APIRoute = async (context) => {
  const t = context.locals.t;
  try {
    const body = await readTextFields(context.request, ['code', 'type', 'redirect', 'remember', 'client'], 2048);
    const code = body?.code.trim() ?? '';
    const type = body?.type || 'totp';
    if (!body || !code || code.length > 64 || (type !== 'totp' && type !== 'recovery')) return refused(t('api.mfa.codeRequired'), 400);
    const wish: Wish = {
      code,
      recovery: type === 'recovery' || code.includes('-') || code.length >= 8,
      redirect: safeRedirectPath(body.redirect || null),
      remember: body.remember === 'yes',
      kind: body.client === 'assistant' ? 'assistant' : 'browser',
    };

    const attempt = await openAttempt(context);
    if (attempt === undefined) return refused(t('auth.errors.tryLater'), 503);
    if (attempt?.factor === 'mail') return await byMail(context, wish, attempt);
    return await byApp(context, wish, attempt);
  } catch (err) {
    console.error('[MFA Challenge API] Unexpected error:', errorCode(err));
    return refused(t('api.serverError'), 500);
  }
};

/** The answer after a right code, with the device remembered when the member asked for it */
async function done(context: APIContext, { redirect, remember, kind }: Wish, userId: string, factor: Factor | null): Promise<Response> {
  const secret = remember && factor ? await trustDevice(context, userId, factor, kind) : null;
  return json({ success: true, redirect, message: context.locals.t(factor ? 'api.mfa.verified' : 'api.mfa.recoveryUsed'), ...(kind === 'assistant' && secret ? { device: secret } : {}) });
}

/** The session this request came with, once the sign-in service has confirmed it */
async function ownSession(context: APIContext): Promise<{ user: User; tokens: SessionTokens } | null> {
  const supabase = createSupabaseServerClient(context);
  const { data, error } = await supabase.auth.getUser();
  const { data: stored } = await supabase.auth.getSession();
  return error || !data.user || !stored.session ? null : { user: data.user, tokens: stored.session };
}

async function byMail(context: APIContext, wish: Wish, attempt: OpenAttempt): Promise<Response> {
  const { locale, t } = context.locals;
  const code = readCode(wish.code);
  // Something that can't be a code costs no try
  if (!code) return refused(t('auth.code.noCode'), 400);
  const own = attempt.confirms ? await ownSession(context) : null;
  if (attempt.confirms && sessionIdOf(own?.tokens.access_token) !== attempt.sessionId) return refused(t('auth.code.gone'), 401, true);

  const tried = await tryCode(context, code);
  if (tried.state === 'taken' || !('userId' in tried)) {
    if (tried.state === 'spent' || tried.state === 'gone') forgetSecret(context);
    const text = tried.state === 'taken' ? t('auth.errors.tryLater') : tryMessage(locale, tried);
    return refused(text, tried.state === 'tryLater' ? 503 : tried.state === 'tooMany' ? 429 : 400, tried.state === 'spent' || tried.state === 'gone');
  }
  forgetSecret(context);
  if (own) {
    if (!(await confirmSession(createSupabaseServiceClient(), own.user.id, own.tokens.access_token, 'mail'))) return refused(t('auth.errors.tryLater'), 503, true);
  } else {
    const user = tried.tokens && (await enterSession(context, tried.userId, tried.tokens, 'mail'));
    if (!user) return refused(t('auth.errors.tryLater'), 503, true);
    await noteSignIn(context, user, { told: true });
  }
  return done(context, wish, tried.userId, 'mail');
}

async function byApp(context: APIContext, wish: Wish, attempt: OpenAttempt | null): Promise<Response> {
  const { locale, t } = context.locals;
  const service = createSupabaseServiceClient();
  if (!service) return refused(t('api.serverError'), 503);
  const own = attempt ? null : await ownSession(context);
  const userId = attempt?.userId ?? own?.user.id;
  if (!userId) return refused(t('auth.code.gone'), 401, true);

  const guess = takeGuess('code', userId, await visitorOf(context, userId));
  if (guess.refused) return apiError(locale, guess.refused === 'here' ? 'auth.errors.tooManyCodes' : 'auth.errors.tooManyCodesAccount', 429);
  let tokens = own?.tokens ?? null;
  if (attempt) {
    const tried = await tryCode(context, null);
    if (tried.state !== 'taken' || !tried.tokens) {
      guess.unchecked();
      const over = tried.state === 'spent' || tried.state === 'gone' || 'userId' in tried;
      return refused('userId' in tried ? t('auth.code.gone') : tryMessage(locale, tried), tried.state === 'tryLater' ? 503 : tried.state === 'tooMany' ? 429 : 400, over);
    }
    tokens = tried.tokens;
  }
  // The waiting session lives in this request only, until the code is right
  const supabase = attempt ? createSupabaseAnonClient() : createSupabaseServerClient(context);
  if (!supabase || !tokens) return refused(t('api.serverError'), 503);

  /** Opens the way: a session from the attempt goes to the browser, the member's own is noted */
  const enter = async (method: ConfirmedBy): Promise<User | null> => {
    if (own) return (await confirmSession(service, userId, own.tokens.access_token, method)) ? own.user : null;
    const { data } = await supabase.auth.getSession();
    return data.session ? enterSession(context, userId, data.session, method) : null;
  };
  if (attempt) {
    const { data, error } = await supabase.auth.setSession(tokens);
    if (error || data.user?.id !== userId) {
      guess.unchecked();
      if (isUnclear(error)) return refused(t('api.serverError'), 503);
      return refused(t('auth.code.gone'), 401, true);
    }
  }

  if (wish.recovery) {
    const claim = await claimRecoveryCode(service, userId, wish.code);
    if (claim.state === 'claimed') guess.right();
    if (claim.state === 'unanswered') guess.unchecked();
    if (claim.state === 'unanswered') return refused(t('api.serverError'), 503);
    if (claim.state === 'refused') return refused(t('api.mfa.recoveryInvalid'), 400);
    // The device is lost: the factor goes, so the member can enter and set it up again. When it stays, so does the code.
    if (!(await removeFactors(service, userId))) {
      await claim.giveBack();
      return refused(t('api.serverError'), 503);
    }
    await forgetTrust(userId);
    if (attempt) await finishAttempt(context);
    const user = await enter('recovery');
    if (!user) return refused(t('auth.errors.tryLater'), 503, true);
    void sendSecurityMail(user, 'mfaRecovered', { origin: context.url.origin });
    await noteSignIn(context, user);
    return done(context, wish, userId, null);
  }

  const { data: factors, error: factorsError } = await supabase.auth.mfa.listFactors();
  if (factorsError) {
    guess.unchecked();
    return refused(t('api.serverError'), 503);
  }
  const factor = factors.totp.find((entry) => entry.status === 'verified');
  if (!factor) {
    guess.unchecked();
    return refused(t('auth.code.gone'), 401, true);
  }
  const { error: verifyError } = await supabase.auth.mfa.challengeAndVerify({ factorId: factor.id, code: wish.code });
  if (!verifyError) guess.right();
  else if (isUnclear(verifyError)) guess.unchecked();
  if (isUnclear(verifyError)) return refused(t('api.serverError'), 503);
  if (verifyError) {
    console.error('[MFA Challenge API] TOTP verification failed:', errorCode(verifyError));
    return refused(t('api.mfa.codeInvalid'), 400);
  }
  const user = await enter('app');
  if (attempt) await finishAttempt(context);
  if (!user) return refused(t('auth.errors.tryLater'), 503, true);
  await noteSignIn(context, user);
  return done(context, wish, userId, 'app');
}
