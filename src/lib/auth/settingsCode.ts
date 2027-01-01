/**
 * The code a settings page asks for beside the password, for changes nobody
 * should make on a device left open: a new password (api/user/password.ts)
 * and closing the account (api/user/closing.ts). Accounts with an app show its
 * code or a recovery code; the others get one by mail unless this session had
 * one in the last ten minutes. A remembered device never counts. Server only.
 */
import type { APIContext } from 'astro';
import type { SupabaseClient, User } from '@supabase/supabase-js';
import type { Database } from '../../types/database.types';
import { apiError, logApiError } from '../api/errors';
import { json } from '../http';
import { claimRecoveryCode, type CodeClaim } from '../mfa/recoveryServer';
import { confirmSession, hasFreshCode, sessionIdOf } from './confirmedSessions';
import { IN_SETTINGS, takeGuess } from './guessLimit';
import { isUnclear } from './sessionEnd';
import { askForCode, openAttempt, PROBLEM_STATUS, tryCode, tryMessage } from './signInAttempt';
import { readCode } from './signInCode';
import { wantsToStay } from './staySignedIn';

type Client = SupabaseClient<Database>;

/** `claim`: the recovery code that was used up for it */
export type Shown = { refusal: Response } | { refusal: null; by: 'app' | 'recovery' | 'mail'; claim: CodeClaim | null };

export interface SecondFactor {
  active: boolean;
  /** The app's factor at the sign-in service */
  appId: string | null;
}

/** Whether the account has a second factor: the flag and the factors themselves; undefined when nobody can say */
export async function secondFactorOf(area: string, service: Client, userId: string, flagged: boolean): Promise<SecondFactor | undefined> {
  const { data, error } = await service.auth.admin.mfa.listFactors({ userId });
  if (error) {
    logApiError(area, 'Listing the factors failed', error);
    return undefined;
  }
  const verified = data.factors.filter((factor) => factor.status === 'verified');
  return { active: flagged || verified.length > 0, appId: verified.find((factor) => factor.factor_type === 'totp')?.id ?? null };
}

const tryLater = (area: string, context: APIContext, what: string, error: unknown): Shown => {
  logApiError(area, what, error);
  return { refusal: apiError(context.locals.locale, 'api.serverError', 503) };
};

/** With an app. `on`: the signed-in client its code is checked with; `raises`: that lifts the session itself, which only the app does */
export async function showAppCode(area: string, context: APIContext, { service, userId, appId, code, on, raises }: { service: Client; userId: string; appId: string | null; code: string; on: Client; raises: boolean }): Promise<Shown> {
  const { t } = context.locals;
  const again = (error: string, status = 400): Shown => ({ refusal: json({ success: false, requiresMfa: true, error }, status) });
  const guess = takeGuess('code', userId, IN_SETTINGS);
  if (guess.refused) return again(t('auth.errors.tooManyCodes'), 429);

  if (code.includes('-') || code.length >= 8) {
    if (raises) {
      guess.unchecked();
      return again(t('api.password.appCodeNeeded'));
    }
    const claim = await claimRecoveryCode(service, userId, code);
    if (claim.state === 'refused') return again(t('api.mfa.recoveryInvalid'));
    if (claim.state === 'unanswered') {
      guess.unchecked();
      return tryLater(area, context, 'Recovery code claim', null);
    }
    guess.right();
    return { refusal: null, by: 'recovery', claim };
  }

  const error = appId ? (await on.auth.mfa.challengeAndVerify({ factorId: appId, code })).error : null;
  if (isUnclear(error)) {
    guess.unchecked();
    return tryLater(area, context, 'Checking the code failed', error);
  }
  if (!appId || error) return again(t('api.password.codeInvalid'));
  guess.right();
  return { refusal: null, by: 'app', claim: null };
}

/** Without an app: a mailed code, when this session had none just now. `sent` says that one is on its way */
export async function showMailCode(area: string, context: APIContext, { service, supabase, user, code: typed, sent }: { service: Client; supabase: Client; user: User; code: string; sent: string }): Promise<Shown> {
  const { locale, t } = context.locals;
  const done: Shown = { refusal: null, by: 'mail', claim: null };
  const again = (error: string): Shown => ({ refusal: json({ success: false, requiresMfa: true, factor: 'mail', error }, 400) });
  const { data: stored } = await supabase.auth.getSession();
  const token = stored.session?.access_token;
  const fresh = await hasFreshCode(service, user.id, token, 'mail');
  if (fresh === undefined || !stored.session) return tryLater(area, context, 'Reading the session failed', null);
  if (fresh) return done;
  const attempt = typed ? await openAttempt(context) : null;
  if (attempt === undefined) return tryLater(area, context, 'Reading the open code failed', null);
  if (attempt?.confirms && attempt.factor === 'mail' && attempt.sessionId === sessionIdOf(token)) {
    const code = readCode(typed);
    if (!code) return again(t('auth.code.noCode'));
    const tried = await tryCode(context, code);
    if (!('userId' in tried)) return again(tryMessage(locale, tried));
    return (await confirmSession(service, user.id, token, 'mail', wantsToStay(context))) ? done : tryLater(area, context, 'Noting the code failed', null);
  }
  const problem = await askForCode(context, user, stored.session, 'mail', { confirms: true });
  return problem ? { refusal: apiError(locale, `auth.errors.${problem}`, PROBLEM_STATUS[problem]) } : again(sent);
}
