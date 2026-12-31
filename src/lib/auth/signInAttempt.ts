/**
 * A sign-in between the password and the second factor (`sign_in_attempts`,
 * migration 20261230110000_second_factor.sql). The browser gets no session
 * yet, only an httpOnly cookie with a secret; the session waits sealed in the
 * database until the code is right. A signed-in member who has to confirm once
 * more (another app, a new password, a session without a code) uses the same
 * steps without a sealed session. Counting, limits and ends are the database's.
 * Server only.
 */
import type { APIContext } from 'astro';
import type { User } from '@supabase/supabase-js';
import { translate, type Locale } from '../../i18n';
import { json } from '../http';
import { errorCode } from '../api/errors';
import { mailLook } from '../mail/colors';
import { mailLocale } from '../mail/crownRequest';
import { signInCodeMail } from '../mail/signInCode';
import { sendMail } from '../mail/send';
import { createSupabaseAnonClient, createSupabaseServerClient, createSupabaseServiceClient } from '../supabase';
import { confirmSession, hasFreshCode, sessionIdOf, type ConfirmedBy } from './confirmedSessions';
import { describeDevice, knownDevice } from './devices';
import { mailCodesPausedUntil } from './mailPause';
import { codeHash, isSecret, makeCode, makeSecret, openSession, sealSession, secretHash, type SessionTokens } from './signInCode';
import { wantsToStay } from './staySignedIn';
import { isTrusted, type Factor } from './trustedDevices';

export const CODE_COOKIE = 'realm_code';
const CODE_SECONDS = 10 * 60;

type Context = Pick<APIContext, 'cookies' | 'request' | 'url'>;

/** Why no code could be asked for; also keys of `auth.errors` */
export type AttemptProblem = 'codeMailFailed' | 'tooManyMails' | 'tryLater';
export const PROBLEM_STATUS: Record<AttemptProblem, number> = { codeMailFailed: 503, tooManyMails: 429, tryLater: 503 };

const secretOf = ({ cookies }: Pick<Context, 'cookies'>): string | null => {
  const value = cookies.get(CODE_COOKIE)?.value;
  return isSecret(value) ? value : null;
};

const keepSecret = ({ cookies, url }: Context, secret: string): void =>
  cookies.set(CODE_COOKIE, secret, { path: '/', maxAge: CODE_SECONDS, httpOnly: true, sameSite: 'lax', secure: url.protocol === 'https:' });

export const forgetSecret = ({ cookies }: Pick<Context, 'cookies'>): void => cookies.delete(CODE_COOKIE, { path: '/' });

const sendCode = (context: Context, user: Pick<User, 'email' | 'user_metadata'>, code: string, confirms: boolean): Promise<boolean> =>
  user.email
    ? sendMail(signInCodeMail({ to: user.email, locale: mailLocale(user.user_metadata), look: mailLook(user.user_metadata), origin: context.url.origin, at: new Date(), device: describeDevice(context.request.headers), code, confirms }))
    : Promise.resolve(false);

/** The database's word for "no more mails now": too many got out, or too many didn't */
const refusalOf = (state: string): AttemptProblem => (state === 'unsent' ? 'codeMailFailed' : 'tooManyMails');

/** A mail that didn't get out counts for nothing: neither its code nor against the account */
async function takeBack(secret: string, code: string): Promise<void> {
  const { error } = (await createSupabaseServiceClient()?.rpc('take_back_sign_in_code', { p_secret_hash: secretHash(secret), p_code_hash: codeHash(secret, code) })) ?? { error: null };
  if (error) console.error('[auth] Taking back an unsent code failed:', errorCode(error));
}

/** Ends the sign-in of these tokens at the service; nobody waits for it */
function dropSession(tokens: SessionTokens | null): void {
  if (!tokens) return;
  void createSupabaseAnonClient()
    ?.auth.admin.signOut(tokens.access_token, 'local')
    .then(({ error }) => error && console.error('[auth] Ending a waiting session failed:', errorCode(error)));
}

/**
 * Asks for the second factor: by mail, or from the app. `confirms`: the
 * session is the member's own and stays in the browser.
 */
export async function askForCode(context: Context, user: User, session: SessionTokens, factor: Factor, { confirms = false } = {}): Promise<AttemptProblem | null> {
  const service = createSupabaseServiceClient();
  const sessionId = sessionIdOf(session.access_token);
  if (!service || !sessionId) return 'tryLater';
  const secret = makeSecret();
  const code = factor === 'mail' ? makeCode() : null;
  const { data: opened, error } = await service.rpc('open_sign_in_attempt', {
    p_user_id: user.id,
    p_session_id: sessionId,
    p_known: (await knownDevice(context, user.id)) !== null,
    p_secret_hash: secretHash(secret),
    ...(code ? { p_code_hash: codeHash(secret, code) } : {}),
    ...(confirms ? {} : { p_sealed_session: sealSession(secret, session) }),
  });
  if (error) {
    console.error('[auth] Starting the second factor failed:', errorCode(error));
    return 'tryLater';
  }
  if (opened !== 'opened') return refusalOf(opened);
  if (code && !(await sendCode(context, user, code, confirms))) {
    await takeBack(secret, code);
    await closeAttempt(secret);
    return 'codeMailFailed';
  }
  keepSecret(context, secret);
  return null;
}

/** The session this request came with, once the sign-in service has confirmed it */
export async function ownSession(context: Pick<Context, 'cookies' | 'request'>): Promise<{ user: User; tokens: SessionTokens } | null> {
  const supabase = createSupabaseServerClient(context);
  const { data, error } = await supabase.auth.getUser();
  const { data: stored } = await supabase.auth.getSession();
  return error || !data.user || !stored.session ? null : { user: data.user, tokens: stored.session };
}

/** What this browser is waiting for */
export interface OpenAttempt {
  userId: string;
  sessionId: string;
  factor: Factor;
  /** A signed-in member confirms once more */
  confirms: boolean;
}

/** The attempt of this browser; null when there is none any more, undefined when nobody can say */
export async function openAttempt(context: Pick<Context, 'cookies'>, now = Date.now()): Promise<OpenAttempt | null | undefined> {
  const secret = secretOf(context);
  if (!secret) return null;
  const service = createSupabaseServiceClient();
  if (!service) return undefined;
  const { data, error } = await service.from('sign_in_attempts').select('user_id, session_id, needs, sealed_session, mailed_at, created_at, finished_at, tries').eq('secret_hash', secretHash(secret)).maybeSingle();
  if (error) {
    console.error('[auth] Reading the open sign-in failed:', errorCode(error));
    return undefined;
  }
  // take_sign_in_try decides; this only says what to show
  const last = Date.parse(data?.mailed_at.at(-1) ?? data?.created_at ?? '');
  if (!data || data.finished_at || data.tries >= 5 || !(now < last + CODE_SECONDS * 1000)) return null;
  return { userId: data.user_id, sessionId: data.session_id, factor: data.needs === 'app' ? 'app' : 'mail', confirms: data.sealed_session === null };
}

export type CodeSent = 'added' | 'wait' | 'enough' | 'gone' | AttemptProblem;

/** One more mail for the same attempt; earlier codes go on counting, a mail may be late */
export async function sendAnotherCode(context: Context): Promise<CodeSent> {
  const secret = secretOf(context);
  const attempt = await openAttempt(context);
  const service = createSupabaseServiceClient();
  if (attempt === undefined || !service) return 'tryLater';
  if (!attempt || !secret || attempt.factor !== 'mail') return 'gone';
  const { data: found, error: userError } = await service.auth.admin.getUserById(attempt.userId);
  if (userError) return 'tryLater';
  const code = makeCode();
  const { data, error } = await service.rpc('add_sign_in_code', { p_secret_hash: secretHash(secret), p_code_hash: codeHash(secret, code) });
  if (error) {
    console.error('[auth] Adding a code failed:', errorCode(error));
    return 'tryLater';
  }
  if (data === 'wait' || data === 'enough' || data === 'gone') return data;
  if (data !== 'added') return refusalOf(data);
  if (!(await sendCode(context, found.user, code, attempt.confirms))) {
    await takeBack(secret, code);
    return 'codeMailFailed';
  }
  keepSecret(context, secret);
  return 'added';
}

export type CodeTry =
  /** `right`: the mailed code; `taken`: an app's code, still to be checked */
  | { state: 'right' | 'taken'; userId: string; sessionId: string; tokens: SessionTokens | null }
  | { state: 'wrong'; triesLeft: number }
  | { state: 'spent' | 'gone' | 'tooMany' | 'tryLater' };

/** Uses one of the five tries; `code` is null for a code the sign-in service checks */
export async function tryCode(context: Pick<Context, 'cookies'>, code: string | null): Promise<CodeTry> {
  const secret = secretOf(context);
  if (!secret) return { state: 'gone' };
  const service = createSupabaseServiceClient();
  if (!service) return { state: 'tryLater' };
  const { data, error } = await service.rpc('take_sign_in_try', { p_secret_hash: secretHash(secret), p_code_hash: code ? codeHash(secret, code) : '' }).maybeSingle();
  if (error || !data) {
    console.error('[auth] Checking the code failed:', errorCode(error));
    return { state: 'tryLater' };
  }
  const tokens = data.sealed_session ? openSession(secret, data.sealed_session) : null;
  switch (data.state) {
    case 'right':
    case 'taken':
      if (data.sealed_session && !tokens) return { state: 'gone' };
      return { state: data.state, userId: data.user_id, sessionId: data.session_id, tokens };
    case 'wrong':
      return { state: 'wrong', triesLeft: data.tries_left };
    case 'spent':
      dropSession(tokens);
      return { state: 'spent' };
    case 'too_many':
      return { state: 'tooMany' };
    default:
      return { state: 'gone' };
  }
}

async function closeAttempt(secret: string): Promise<void> {
  const service = createSupabaseServiceClient();
  if (!service) return;
  const { data, error } = await service.from('sign_in_attempts').select('sealed_session').eq('secret_hash', secretHash(secret)).is('finished_at', null).maybeSingle();
  const { error: closeError } = await service.from('sign_in_attempts').update({ finished_at: new Date().toISOString(), sealed_session: null }).eq('secret_hash', secretHash(secret));
  if (error || closeError) console.error('[auth] Closing the open sign-in failed:', errorCode(error ?? closeError));
  if (data?.sealed_session) dropSession(openSession(secret, data.sealed_session));
}

/** The member turns back: the waiting session ends and the browser forgets it */
export async function leaveAttempt(context: Pick<Context, 'cookies'>): Promise<void> {
  const secret = secretOf(context);
  forgetSecret(context);
  if (secret) await closeAttempt(secret);
}

/** An app's code was right: the attempt is over, its session goes on */
export async function finishAttempt(context: Pick<Context, 'cookies'>): Promise<void> {
  const secret = secretOf(context);
  forgetSecret(context);
  const service = secret ? createSupabaseServiceClient() : null;
  if (!secret || !service) return;
  const { error } = await service.from('sign_in_attempts').update({ finished_at: new Date().toISOString(), sealed_session: null, tries: 0 }).eq('secret_hash', secretHash(secret));
  if (error) console.error('[auth] Closing the open sign-in failed:', errorCode(error));
}

/** Gives the browser its session, noted as confirmed first, so no request ever carries one the gate doesn't know */
export async function enterSession(context: Context, userId: string, tokens: SessionTokens, method: ConfirmedBy): Promise<User | null> {
  if (!(await confirmSession(createSupabaseServiceClient(), userId, tokens.access_token, method, wantsToStay(context)))) return null;
  const { data, error } = await createSupabaseServerClient(context).auth.setSession(tokens);
  if (error) console.error('[auth] Opening the session failed:', errorCode(error));
  return !error && data.user?.id === userId ? data.user : null;
}

/** The second factor of an account: its app, or codes by mail; null when nobody can say */
export async function factorOf(service: ReturnType<typeof createSupabaseServiceClient>, userId: string): Promise<Factor | null> {
  const listed = await service?.auth.admin.mfa.listFactors({ userId });
  if (listed?.error) console.error('[auth] Listing the factors failed:', errorCode(listed.error));
  if (!listed || listed.error) return null;
  return listed.data.factors.some((entry) => entry.status === 'verified') ? 'app' : 'mail';
}

/**
 * Whoever changes the account's app or replaces a vault has shown a code in the last ten minutes;
 * a pause of the mails spares nobody. Otherwise the answer sends the page to
 * the code page, which comes back; null when the way is free.
 */
export async function refuseWithoutFreshCode(context: Pick<APIContext, 'cookies' | 'request' | 'url' | 'locals'>, factor: Factor): Promise<Response | null> {
  const { t } = context.locals;
  const own = await ownSession(context);
  const fresh = own && (await hasFreshCode(createSupabaseServiceClient(), own.user.id, own.tokens.access_token, factor));
  if (fresh) return null;
  if (!own || fresh === undefined) return json({ success: false, error: t('api.serverError') }, 503);
  // Whoever turned back a moment ago goes on with the code already sent
  const open = await openAttempt(context);
  const waiting = open?.confirms && open.factor === factor && open.sessionId === sessionIdOf(own.tokens.access_token);
  const problem = waiting ? null : await askForCode(context, own.user, own.tokens, factor, { confirms: true });
  if (problem) return json({ success: false, code: problem, error: t(`auth.errors.${problem}`) }, PROBLEM_STATUS[problem]);
  return json({ success: false, code: 'mfaRequired', error: t('auth.guard.mfaRequired') }, 401);
}

export type SignInStep = { step: 'in' } | { step: 'code'; factor: Factor } | { step: 'refused'; problem: AttemptProblem };

/**
 * After a right password (or provider): straight in while mail codes are
 * paused or for an assistant on a remembered device, otherwise the code.
 * `assistant` is the secret it keeps, '' when it has none yet; null for browsers.
 */
export async function continueSignIn(context: Context, user: User, session: SessionTokens, assistant: string | null = null): Promise<SignInStep> {
  const service = createSupabaseServiceClient();
  const factor = await factorOf(service, user.id);
  if (!service || !factor) {
    dropSession(session);
    return { step: 'refused', problem: 'tryLater' };
  }
  const enter = async (method: ConfirmedBy): Promise<SignInStep> => ((await enterSession(context, user.id, session, method)) ? { step: 'in' } : { step: 'refused', problem: 'tryLater' });

  if (assistant && (await isTrusted(user.id, factor, assistant))) return enter(`${factor}-device`);
  if (factor === 'mail' && (await mailCodesPausedUntil(service))) return enter('pause');
  const problem = await askForCode(context, user, session, factor);
  if (problem) dropSession(session);
  return problem ? { step: 'refused', problem } : { step: 'code', factor };
}

/** The text for a try that opened nothing */
export function tryMessage(locale: Locale, tried: Extract<CodeTry, { state: 'wrong' | 'spent' | 'gone' | 'tooMany' | 'tryLater' }>): string {
  if (tried.state === 'wrong') return translate(locale, tried.triesLeft === 1 ? 'auth.code.wrongLast' : 'auth.code.wrong', { count: tried.triesLeft });
  const keys = { spent: 'auth.code.spent', gone: 'auth.code.gone', tooMany: 'auth.errors.tooManyCodesAccount', tryLater: 'auth.errors.tryLater' } as const;
  return translate(locale, keys[tried.state]);
}
