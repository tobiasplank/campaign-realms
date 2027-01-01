/**
 * Request middleware: binds locale and translator, the Supabase clients and
 * the user to `locals`, then guards pages and API routes (bans, maintenance,
 * second factor via mfaGate, admin, vault onboarding, pages of another account, writes of outdated pages) and adds the security
 * headers to every answer (audit fix plan WP-06, WP-11, WP-22).
 */
import type { AstroCookies } from 'astro';
import { defineMiddleware, sequence } from 'astro:middleware';
import { createSupabaseServerClient, createSupabaseServiceClient, dropSessionCookies, extendSessionCookies, keepSessionCookies, refusedByService, sentAccessToken } from './lib/supabase';
import { pendingAddressOf } from './lib/auth/pendingAddress';
import { describeSession, hasRunOut, noteRanOut } from './lib/auth/confirmedSessions';
import { readProfileFlags } from './lib/auth/profileFlags';
import { ACCOUNT_CHANGED_CODE, ACCOUNT_CHANGED_HEADER, ACCOUNT_HEADER, refusesAccount } from './lib/auth/accountGuard';
import { renewDevice } from './lib/auth/devices';
import { forgetStay, isNoteDue, isUnused, noteUse, wantsToStay, wishToStay } from './lib/auth/staySignedIn';
import { errorCode } from './lib/api/errors';
import { CODE_COOKIE } from './lib/auth/signInAttempt';
import { hasMfaFactor, isConfirmed, mfaGate, readSessionAssurance, MFA_CHALLENGE_PATH, MFA_SETUP_PATH, type SessionAssurance } from './lib/auth/mfaGate';
import { isEndedSession, isUnclear, refusesEnded, SESSION_ENDED_CODE, SESSION_ENDED_HEADER } from './lib/auth/sessionEnd';
import { getSystemSettings } from './lib/settings';
import { LOCALE_COOKIE, LOCALE_COOKIE_MAX_AGE, resolveLocale, translator } from './i18n';
import type { LocaleSetting } from './i18n/negotiate';
import { json, safeRedirectPath } from './lib/http';
import { isStaticPath } from './lib/staticPaths';
import { keepAccount } from './lib/closing/kept';
import { watchClosing } from './lib/closing/watch';
import { keepRemoving } from './lib/storage/removals';
import { isProtected } from './lib/auth/protectedPages';
import { needsVaultOnboarding, VAULT_ONBOARDING_PATH, VAULT_UNLOCK_PATH } from './lib/auth/vaultOnboarding';
import { ADDRESS_CHANGED_PATH, PASSWORD_RESET_PATH } from './lib/auth/passwordReset';
import { neverStored, withSecurityHeaders } from './lib/securityHeaders';
import { readUserPreferences, type UserPreferences } from './lib/preferences';
import { loadReleaseNotes } from './lib/releases/store';
import { readSeenReleases, unseenNotes } from './lib/releases/notes';
import { CLIENT_HEADER, OUTDATED_CODE, OUTDATED_STATUS, refusesClient } from './lib/versions/client';
import { serverVersions } from './lib/versions/current';
import { refusals } from './lib/versions/refusals';

const AUTH_ROUTES = ['/login', '/register'];
/** Routes that work without a sign-in: signing in and out, links from mails, reports */
const WITHOUT_ACCOUNT = /^\/api\/(?:auth\/(?!mfa\/|reset$)|bug-reports$|feedback$)/;

/**
 * Keeps the device's language cookie in line with the account's choice, so
 * this device stays in that language after signing out.
 */
function syncLocaleCookie(cookies: AstroCookies, language: LocaleSetting | undefined): void {
  if (!language) return;
  const current = cookies.get(LOCALE_COOKIE)?.value;
  if (language === 'system') {
    if (current !== undefined) cookies.delete(LOCALE_COOKIE, { path: '/' });
  } else if (current !== language) {
    cookies.set(LOCALE_COOKIE, language, { path: '/', maxAge: LOCALE_COOKIE_MAX_AGE, sameSite: 'lax', httpOnly: false });
  }
}

/** A sign-in that only ran out is over like one whose cookies are gone: an open page keeps what was typed, and its keys, until somebody signs in again */
function forgetUnused(context: Parameters<typeof dropSessionCookies>[0]): void {
  forgetStay(context);
  dropSessionCookies(context);
}

const guard = defineMiddleware(async (context, next) => {
  if (!context.isPrerendered) {
    keepRemoving();
    watchClosing();
  }
  const { pathname, search } = context.url;

  // Initialize server-side Supabase client with cookie management
  const supabase = createSupabaseServerClient(context);
  context.locals.supabase = supabase;

  // Verify user securely on server via getUser()
  let user: {
    id: string;
    email?: string;
    pendingEmail?: string | null;
    username?: string;
    displayName?: string;
    avatarUrl?: string;
    mfaEnabled?: boolean;
    isAdmin?: boolean;
    isBanned?: boolean;
    hasIdentity?: boolean;
    preferences: UserPreferences;
    unseenReleases: string[];
  } | null = null;

  // The sign-in service refuses the session of a suspended account by itself
  let refusedAsBanned = false;
  // No answer about the session: neither signed in nor signed out
  let unanswered: boolean;
  let assurance: SessionAssurance | null = null;
  // Only a clear answer counts, never a broken connection or a busy server
  let ended = false;
  // Not used for too long (staySignedIn.ts)
  let unused = false;

  try {
    const {
      data: { user: authUser },
      error,
    } = await supabase.auth.getUser();
    refusedAsBanned = error?.code === 'user_banned';
    unanswered = Boolean(error) && isUnclear(error);
    ended = isEndedSession(error, refusedByService(context));
    if (ended && (await hasRunOut(createSupabaseServiceClient(), sentAccessToken(context.request)))) {
      ended = false;
      unused = true;
      forgetUnused(context);
    }
    // Unclear: the next request may work. Ended: every open page has to hear it, also after a request that names no account
    if (ended || unanswered) keepSessionCookies(context);

    if (!error && authUser) {
      const reading = readSessionAssurance(supabase, authUser);
      let username = authUser.user_metadata?.username || authUser.user_metadata?.user_name;
      let displayName =
        authUser.user_metadata?.display_name ||
        authUser.user_metadata?.displayName ||
        authUser.user_metadata?.full_name;
      let avatarUrl = authUser.user_metadata?.avatar_url || authUser.user_metadata?.picture;
      let mfaEnabled = authUser.user_metadata?.mfa_enabled || false;
      let isAdmin = Boolean(authUser.app_metadata?.is_admin);
      let isBanned = false;
      let mayBeKept = false;
      // Unknown until the profile is read; unknown never forces the onboarding
      let hasIdentity: boolean | undefined;

      // Profile is the single source of truth. Public columns come with the
      // user's client; the privilege flags only with the service role (WP-01).
      try {
        const [{ data: profile }, flags] = await Promise.all([
          supabase
            .from('profiles')
            .select('username, display_name, avatar_url, public_key_x25519')
            .eq('id', authUser.id)
            .maybeSingle(),
          readProfileFlags(createSupabaseServiceClient(), authUser.id),
        ]);

        if (profile) {
          if (profile.username) username = profile.username;
          if (profile.display_name) displayName = profile.display_name;
          if (profile.avatar_url) avatarUrl = profile.avatar_url;
          hasIdentity = Boolean(profile.public_key_x25519);
        }
        if (flags) {
          mfaEnabled = flags.mfaEnabled;
          isAdmin = flags.isAdmin;
          isBanned = flags.isBanned;
          mayBeKept = flags.mayBeKept;
        }
      } catch {
        // Fallback to app_metadata if table is not accessible
      }

      assurance = await reading;
      unanswered = assurance === null;
      const use = assurance?.use;
      if (use && isUnused(use)) {
        unused = true;
        assurance = null;
        await noteRanOut(createSupabaseServiceClient(), use.sessionId);
        const { error: endError } = await supabase.auth.signOut({ scope: 'local' });
        if (endError) console.error('[auth] Ending an unused sign-in failed:', errorCode(endError));
        forgetUnused(context);
      } else if (use && (isNoteDue(use) || (use.stays && !wantsToStay(context)))) {
        // Used again after a while, or signed in before there was a choice
        if (use.stays) {
          wishToStay(context, 'yes');
          extendSessionCookies(context);
        }
        void noteUse(authUser.id, use, renewDevice(context));
      }
      // Signed in again within the three days: nothing is deleted
      if (mayBeKept && !isBanned && assurance && isConfirmed(assurance)) await keepAccount(context, authUser);
      if (assurance?.use && assurance.described === false) void describeSession(assurance.use.sessionId, context.request.headers);
      user = {
        id: authUser.id,
        email: authUser.email,
        pendingEmail: pendingAddressOf(authUser, Date.now()),
        username: username || authUser.email?.split('@')[0],
        displayName: displayName || username || authUser.email?.split('@')[0] || 'Adventurer',
        avatarUrl,
        mfaEnabled,
        isAdmin,
        isBanned,
        hasIdentity,
        preferences: readUserPreferences(authUser.user_metadata),
        unseenReleases: unseenNotes(await loadReleaseNotes(), readSeenReleases(authUser.user_metadata), authUser.created_at).map((note) => note.id),
      };
    }
  } catch {
    user = null;
    unanswered = true;
  }
  if (unanswered || unused) user = null;

  context.locals.user = user;
  context.locals.assurance = assurance;
  context.locals.sessionEnded = ended;
  context.locals.signInUnclear = unanswered;

  // The account's language choice beats the browser's (plan 20261215_plan_system_preferences.md)
  // once the session has shown its second factor; until then this device decides
  const language = assurance && isConfirmed(assurance) ? user?.preferences.language : undefined;
  context.locals.locale = resolveLocale(context, language);
  context.locals.t = translator(context.locals.locale);
  syncLocaleCookie(context.cookies, language);

  // Nobody passes without an answer, and nobody is signed out for it either
  if (unanswered && !isStaticPath(pathname)) {
    if (pathname.startsWith('/api/') && !WITHOUT_ACCOUNT.test(pathname)) return json({ success: false, error: context.locals.t('api.serverError') }, 503);
    if (isProtected(pathname) || pathname === MFA_CHALLENGE_PATH) return next('/unavailable');
  }

  // A page that still holds keys drops them; the account may have signed out this device from another one
  if (refusesEnded(pathname, context.request.headers.get(ACCOUNT_HEADER), ended || user?.isBanned === true)) {
    const refusal = json({ success: false, code: SESSION_ENDED_CODE, error: context.locals.t('api.unauthenticated') }, 401);
    refusal.headers.set(SESSION_ENDED_HEADER, '1');
    return refusal;
  }

  // The request may still carry it, so no route gets to see it
  if (unused && pathname.startsWith('/api/') && !WITHOUT_ACCOUNT.test(pathname)) return json({ success: false, error: context.locals.t('api.unauthenticated') }, 401);

  // 1. Check if user is banned
  if (user?.isBanned || refusedAsBanned) {
    // Allow logout API so client can cleanly terminate session
    if (pathname === '/api/auth/logout') {
      return next();
    }

    if (pathname.startsWith('/api/')) {
      return new Response(
        JSON.stringify({
          success: false,
          error: 'userBanned',
          message: context.locals.t('auth.errors.userBanned'),
        }),
        { status: 403, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // The login page signs out and drops the keys of this browser
    if (pathname !== '/login') return context.redirect('/login?error=userBanned');
    await supabase.auth.signOut();
    dropSessionCookies(context);
    context.locals.user = null;
    context.locals.sessionEnded = true;
    return next();
  }

  // A page opened for another account than the one signed in now must do nothing in its name
  if (refusesAccount(pathname, context.request.headers.get(ACCOUNT_HEADER), user?.id ?? null)) {
    const refusal = json({ success: false, code: ACCOUNT_CHANGED_CODE, error: context.locals.t('api.accountChanged') }, 403);
    refusal.headers.set(ACCOUNT_CHANGED_HEADER, '1');
    return refusal;
  }

  // 2. Fetch platform system settings
  const settings = await getSystemSettings(supabase);

  // 3. Maintenance mode enforcement for non-admin users
  const isMaintenanceRoute = pathname === '/maintenance';
  // The legal pages stay reachable in every state (imprint and privacy duties)
  const isLegalRoute = pathname === '/imprint' || pathname === '/privacy';
  const isAuthAllowedInMaintenance =
    isLegalRoute ||
    pathname === '/login' ||
    pathname === '/login/mfa' ||
    pathname === '/api/auth/login' ||
    pathname === '/api/auth/logout' ||
    pathname === '/api/auth/mfa/challenge' ||
    pathname === '/api/auth/mfa/send';

  if (settings.maintenance_mode && (!user || !user.isAdmin)) {
    if (isMaintenanceRoute || isAuthAllowedInMaintenance) {
      return next();
    }

    if (pathname.startsWith('/api/')) {
      return new Response(
        JSON.stringify({
          success: false,
          error: 'maintenanceMode',
          message: settings.maintenance_message || context.locals.t('admin.maintenance.defaultMessage'),
        }),
        { status: 503, headers: { 'Content-Type': 'application/json' } }
      );
    }

    return context.redirect('/maintenance');
  }

  // If maintenance is inactive and user visits /maintenance, redirect to home/dashboard
  if (!settings.maintenance_mode && isMaintenanceRoute) {
    return context.redirect(user ? '/dashboard' : '/');
  }

  // 4. MFA: no session passes, pages and API routes alike, before it has shown
  // its second factor, an app's or a mailed code; with the platform setting,
  // accounts without an app set one up first (WP-02). The levels come from the
  // sign-in service's answer, not the profile.
  const mfa = mfaGate(pathname, isStaticPath(pathname) ? null : assurance, settings.mfa_enforced_globally);
  if (mfa !== 'pass') {
    if (pathname.startsWith('/api/')) {
      const code = mfa === 'challenge' ? 'mfaRequired' : 'mfaSetupRequired';
      return json({ success: false, code, error: context.locals.t(`auth.guard.${code}`) }, mfa === 'challenge' ? 401 : 403);
    }
    const back = encodeURIComponent(`${pathname}${search}`);
    return context.redirect(`${mfa === 'challenge' ? MFA_CHALLENGE_PATH : MFA_SETUP_PATH}?redirect=${back}`);
  }

  // 5. Admin route & API protections
  const isAdminRoute = pathname === '/admin' || pathname.startsWith('/admin/');
  const isAdminApiRoute = pathname === '/api/admin' || pathname.startsWith('/api/admin/');

  if (isAdminApiRoute) {
    if (!user) {
      return new Response(
        JSON.stringify({ success: false, error: 'unauthorized', message: context.locals.t('api.unauthenticated') }),
        { status: 401, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (!user.isAdmin) {
      return new Response(
        JSON.stringify({ success: false, error: 'forbidden', message: context.locals.t('api.admin.required') }),
        { status: 403, headers: { 'Content-Type': 'application/json' } }
      );
    }
  }

  if (isAdminRoute) {
    if (!user) {
      const redirectUrl = encodeURIComponent(`${pathname}${search}`);
      return context.redirect(`/login?redirect=${redirectUrl}`);
    }
    if (!user.isAdmin) {
      return context.redirect('/dashboard');
    }
  }

  // 6. Gameplay creation restrictions for administrators (campaigns & characters)
  const isGameplayCreationRoute =
    pathname === '/campaigns/new' ||
    pathname.startsWith('/campaigns/new/') ||
    pathname === '/characters/new' ||
    pathname.startsWith('/characters/new/') ||
    pathname === '/characters/premade' ||
    pathname.startsWith('/characters/premade/');

  const isGameplayCreationApi =
    pathname === '/api/campaigns/create' ||
    pathname.startsWith('/api/characters');

  if (user && user.isAdmin) {
    if (isGameplayCreationApi) {
      return new Response(
        JSON.stringify({
          success: false,
          error: 'adminForbidden',
          message: context.locals.t('api.admin.noCreate'),
        }),
        { status: 403, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (isGameplayCreationRoute) {
      return context.redirect('/admin');
    }
  }

  // 7. Pages that are too old, or newer than this server, can read but not write (plan 01, section 6)
  if (refusesClient(context.request.method, pathname, context.request.headers.get(CLIENT_HEADER), serverVersions())) {
    refusals.add(Date.now());
    return json({ success: false, code: OUTDATED_CODE, error: context.locals.t('api.clientOutdated') }, OUTDATED_STATUS);
  }

  // Skip redirect logic for other API routes and static assets
  if (pathname.startsWith('/api/') || isStaticPath(pathname)) {
    return next();
  }

  const isMfaRoute = pathname === MFA_CHALLENGE_PATH || pathname.startsWith(`${MFA_CHALLENGE_PATH}/`);
  const isMfaSetupRoute = pathname === MFA_SETUP_PATH;
  const isProtectedRoute = isProtected(pathname);
  // The vault unlock step and the new password form are for signed-in users, the note on a changed address for everyone
  const isAuthRoute =
    pathname !== VAULT_UNLOCK_PATH &&
    pathname !== PASSWORD_RESET_PATH &&
    pathname !== ADDRESS_CHANGED_PATH &&
    AUTH_ROUTES.some((route) => pathname === route || pathname.startsWith(`${route}/`));

  // Handle MFA challenge route specifically
  if (isMfaRoute) {
    // Waiting for a code comes before there is a session; the page looks whether it still does
    if (context.cookies.has(CODE_COOKIE)) return next();
    if (!user) {
      return context.redirect('/login');
    }
    // Nothing to confirm; an app's code can still raise a remembered device, for the admin page
    if (!assurance || (isConfirmed(assurance) && (!hasMfaFactor(assurance) || assurance.current === 'aal2'))) {
      return context.redirect(safeRedirectPath(context.url.searchParams.get('redirect')));
    }
    return next();
  }

  // The MFA setup step is only for signed-in accounts without a factor
  if (isMfaSetupRoute) {
    if (!user) return context.redirect(`/login?redirect=${encodeURIComponent(`${pathname}${search}`)}`);
    if (assurance && hasMfaFactor(assurance)) return context.redirect(safeRedirectPath(context.url.searchParams.get('redirect')));
    return next();
  }

  // Redirect unauthenticated requests to protected pages
  if (isProtectedRoute) {
    if (!user) {
      const redirectUrl = encodeURIComponent(`${pathname}${search}`);
      return context.redirect(`/login?redirect=${redirectUrl}`);
    }
  }

  // Accounts without a vault finish the registration first
  if (needsVaultOnboarding(pathname, user)) {
    return context.redirect(`${VAULT_ONBOARDING_PATH}?redirect=${encodeURIComponent(`${pathname}${search}`)}`);
  }

  // Redirect authenticated users away from login/register; without a code they may still need the recovery seed
  if (isAuthRoute && user && (!assurance || isConfirmed(assurance))) {
    return context.redirect(safeRedirectPath(context.url.searchParams.get('redirect')));
  }

  return next();
});

/** Security headers on every answer, redirects and errors of the guard included (SEC-11) */
const headers = defineMiddleware(async (context, next) => {
  const response = withSecurityHeaders(await next(), import.meta.env.DEV);
  // It tells the browser to forget a sign-in, which is wrong once there is a new one
  return context.locals.sessionEnded ? neverStored(response) : response;
});

export const onRequest = sequence(headers, guard);
