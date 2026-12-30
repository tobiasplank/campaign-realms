/**
 * What the page /login/mfa has to ask for: the code of the sign-in this
 * browser waits in, or, for a session that is open but not confirmed yet
 * (signed in while a new release was starting, app set up on another device),
 * a code for that session. Server only.
 */
import type { APIContext } from 'astro';
import { createSupabaseServiceClient } from '../supabase';
import { errorCode } from '../api/errors';
import { confirmSession } from './confirmedSessions';
import { mailCodesPausedUntil } from './mailPause';
import { hasMfaFactor, isConfirmed } from './mfaGate';
import { askForCode, forgetSecret, openAttempt, ownSession, type AttemptProblem } from './signInAttempt';
import { maskEmail } from './signInCode';
import { wantsToStay } from './staySignedIn';
import type { Factor } from './trustedDevices';

export type CodeStep =
  | { leave: string }
  /** `email`: where the code went, masked; `within`: a signed-in member confirms once more and can go back */
  | { leave: null; factor: Factor; email: string; within: boolean; problem: AttemptProblem | null };

export async function codeStep(context: Pick<APIContext, 'cookies' | 'request' | 'url' | 'locals'>, back: string): Promise<CodeStep> {
  const { user, assurance } = context.locals;
  const within = Boolean(user && assurance && isConfirmed(assurance));
  const attempt = await openAttempt(context);
  if (attempt === undefined) return { leave: null, factor: 'mail', email: '', within, problem: 'tryLater' };
  if (attempt && (!attempt.confirms || user?.id === attempt.userId)) {
    return { leave: null, factor: attempt.factor, email: attempt.factor === 'mail' ? await addressOf(attempt.userId) : '', within: attempt.confirms && within, problem: null };
  }

  forgetSecret(context);
  if (!user || !assurance) return { leave: `/login?error=codeExpired&redirect=${encodeURIComponent(back)}` };
  if (assurance.current === 'aal2' || (within && !hasMfaFactor(assurance))) return { leave: back };
  if (hasMfaFactor(assurance)) return { leave: null, factor: 'app', email: '', within, problem: null };

  const own = await ownSession(context);
  if (!own) return { leave: null, factor: 'mail', email: '', within, problem: 'tryLater' };
  const service = createSupabaseServiceClient();
  if ((await mailCodesPausedUntil(service)) && (await confirmSession(service, own.user.id, own.tokens.access_token, 'pause', wantsToStay(context)))) return { leave: back };
  const problem = await askForCode(context, own.user, own.tokens, 'mail', { confirms: true });
  return { leave: null, factor: 'mail', email: maskEmail(own.user.email ?? ''), within, problem };
}

async function addressOf(userId: string): Promise<string> {
  const found = await createSupabaseServiceClient()?.auth.admin.getUserById(userId);
  if (found?.error) console.error('[auth] Reading the address for the code page failed:', errorCode(found.error));
  return maskEmail(found?.data.user?.email ?? '');
}
