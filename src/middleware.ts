import { defineMiddleware } from 'astro:middleware';
import { createSupabaseServerClient, createSupabaseServiceClient } from './lib/supabase';
import { readProfileFlags } from './lib/auth/profileFlags';
import { getSystemSettings } from './lib/settings';
import { resolveLocale } from './i18n';
import { safeRedirectPath } from './lib/http';
import { needsVaultOnboarding, VAULT_ONBOARDING_PATH, VAULT_UNLOCK_PATH } from './lib/auth/vaultOnboarding';
import { PASSWORD_RESET_PATH } from './lib/auth/passwordReset';

const PROTECTED_ROUTES = ['/dashboard', '/campaigns', '/characters', '/profile', '/settings', '/admin', '/onboarding', VAULT_UNLOCK_PATH, PASSWORD_RESET_PATH];
const AUTH_ROUTES = ['/login', '/register'];

export const onRequest = defineMiddleware(async (context, next) => {
  const { pathname, search } = context.url;

  // Resolve user / request locale
  context.locals.locale = resolveLocale(context);

  // Initialize server-side Supabase client with cookie management
  const supabase = createSupabaseServerClient(context);
  context.locals.supabase = supabase;

  // Verify user securely on server via getUser()
  let user: {
    id: string;
    email?: string;
    username?: string;
    displayName?: string;
    avatarUrl?: string;
    mfaEnabled?: boolean;
    isAdmin?: boolean;
    isBanned?: boolean;
    hasIdentity?: boolean;
  } | null = null;

  try {
    const {
      data: { user: authUser },
      error,
    } = await supabase.auth.getUser();

    if (!error && authUser) {
      let username = authUser.user_metadata?.username || authUser.user_metadata?.user_name;
      let displayName =
        authUser.user_metadata?.display_name ||
        authUser.user_metadata?.displayName ||
        authUser.user_metadata?.full_name;
      let avatarUrl = authUser.user_metadata?.avatar_url || authUser.user_metadata?.picture;
      let mfaEnabled = authUser.user_metadata?.mfa_enabled || false;
      let isAdmin = Boolean(authUser.app_metadata?.is_admin);
      let isBanned = false;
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
        }
      } catch {
        // Fallback to app_metadata if table is not accessible
      }

      user = {
        id: authUser.id,
        email: authUser.email,
        username: username || authUser.email?.split('@')[0],
        displayName: displayName || username || authUser.email?.split('@')[0] || 'Adventurer',
        avatarUrl,
        mfaEnabled,
        isAdmin,
        isBanned,
        hasIdentity,
      };
    }
  } catch (err) {
    user = null;
  }

  context.locals.user = user;

  // 1. Check if user is banned
  if (user && user.isBanned) {
    // Allow logout API so client can cleanly terminate session
    if (pathname === '/api/auth/logout') {
      return next();
    }

    if (pathname.startsWith('/api/')) {
      return new Response(
        JSON.stringify({
          error: 'userBanned',
          message: 'Your account has been suspended by a realm administrator.',
        }),
        { status: 403, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // Sign out user and redirect to login with banned message
    await supabase.auth.signOut();
    context.locals.user = null;
    return context.redirect('/login?error=banned');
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
    pathname === '/api/auth/mfa/challenge';

  if (settings.maintenance_mode && (!user || !user.isAdmin)) {
    if (isMaintenanceRoute || isAuthAllowedInMaintenance) {
      return next();
    }

    if (pathname.startsWith('/api/')) {
      return new Response(
        JSON.stringify({
          error: 'maintenanceMode',
          message: settings.maintenance_message || 'The Realm is currently in maintenance mode.',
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

  // 4. Admin route & API protections
  const isAdminRoute = pathname === '/admin' || pathname.startsWith('/admin/');
  const isAdminApiRoute = pathname === '/api/admin' || pathname.startsWith('/api/admin/');

  if (isAdminApiRoute) {
    if (!user) {
      return new Response(
        JSON.stringify({ error: 'unauthorized', message: 'Authentication required' }),
        { status: 401, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (!user.isAdmin) {
      return new Response(
        JSON.stringify({ error: 'forbidden', message: 'Administrator privileges required' }),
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

  // 5. Gameplay creation restrictions for administrators (campaigns & characters)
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
          error: 'adminForbidden',
          message: 'Administrators are not permitted to create campaigns or characters. Global administrators manage and monitor platform infrastructure.',
        }),
        { status: 403, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (isGameplayCreationRoute) {
      return context.redirect('/admin');
    }
  }

  // Skip redirect logic for other API routes and static assets
  if (pathname.startsWith('/api/') || pathname.startsWith('/_') || pathname.includes('.')) {
    return next();
  }

  // Check MFA Assurance Level for users with active MFA
  let aalLevel: 'aal1' | 'aal2' = 'aal1';
  if (user && user.mfaEnabled) {
    try {
      const { data: aalData } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
      if (aalData?.currentLevel === 'aal2') {
        aalLevel = 'aal2';
      }
    } catch {
      // default aal1
    }
  }

  const isMfaRoute = pathname === '/login/mfa' || pathname.startsWith('/login/mfa/');
  const isProtectedRoute = PROTECTED_ROUTES.some((route) => pathname === route || pathname.startsWith(`${route}/`));
  // The vault unlock step and the new password form are for signed-in users
  const isAuthRoute =
    pathname !== VAULT_UNLOCK_PATH &&
    pathname !== PASSWORD_RESET_PATH &&
    AUTH_ROUTES.some((route) => pathname === route || pathname.startsWith(`${route}/`));

  // Handle MFA challenge route specifically
  if (isMfaRoute) {
    if (!user) {
      return context.redirect('/login');
    }
    if (aalLevel === 'aal2' || !user.mfaEnabled) {
      return context.redirect(safeRedirectPath(context.url.searchParams.get('redirect')));
    }
    return next();
  }

  // Redirect unauthenticated requests to protected pages
  if (isProtectedRoute) {
    if (!user) {
      const redirectUrl = encodeURIComponent(`${pathname}${search}`);
      return context.redirect(`/login?redirect=${redirectUrl}`);
    }

    // If user has MFA enabled but has not completed AAL2 challenge
    if (user.mfaEnabled && aalLevel !== 'aal2') {
      const redirectUrl = encodeURIComponent(`${pathname}${search}`);
      return context.redirect(`/login/mfa?redirect=${redirectUrl}`);
    }
  }

  // Accounts without a vault finish the registration first
  if (needsVaultOnboarding(pathname, user)) {
    return context.redirect(`${VAULT_ONBOARDING_PATH}?redirect=${encodeURIComponent(`${pathname}${search}`)}`);
  }

  // Redirect authenticated users away from login/register
  if (isAuthRoute && user) {
    if (user.mfaEnabled && aalLevel !== 'aal2') {
      const target = safeRedirectPath(context.url.searchParams.get('redirect'));
      return context.redirect(`/login/mfa?redirect=${encodeURIComponent(target)}`);
    }

    return context.redirect(safeRedirectPath(context.url.searchParams.get('redirect')));
  }

  return next();
});
