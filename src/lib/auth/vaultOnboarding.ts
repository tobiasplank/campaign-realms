/**
 * Every account needs a vault (encryption keys) before it uses the app. The
 * middleware sends signed-in users without one to /onboarding/vault, the
 * second step of the registration (plan 20261212_plan_alpha_launch.md, A1b).
 */

/** App areas that need the vault; auth pages, legal pages and the API never redirect */
const VAULT_AREAS = ['/dashboard', '/campaigns', '/characters', '/catalog', '/join', '/profile', '/settings'];

export const VAULT_ONBOARDING_PATH = '/onboarding/vault';
export const VAULT_UNLOCK_PATH = '/login/unlock';

export function needsVaultOnboarding(pathname: string, user: { isAdmin?: boolean; hasIdentity?: boolean } | null): boolean {
  if (!user || user.isAdmin || user.hasIdentity !== false) return false;
  return VAULT_AREAS.some((area) => pathname === area || pathname.startsWith(`${area}/`));
}

/** Where to send a user after login: the vault unlock step, then the target */
export const afterLoginPath = (target: string): string => `${VAULT_UNLOCK_PATH}?redirect=${encodeURIComponent(target)}`;
