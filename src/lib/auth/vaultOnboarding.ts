/**
 * Every account needs a vault (encryption keys) before it uses the app. The
 * middleware sends signed-in users without one to /onboarding/vault, the
 * last step of the registration (plan 20261212_plan_alpha_launch.md, A1b). The
 * step before it, app or mail for the codes, only follows the confirmation link.
 */

/** App areas that need the vault; auth pages, legal pages and the API never redirect */
const VAULT_AREAS = ['/dashboard', '/campaigns', '/characters', '/catalog', '/join', '/profile', '/settings'];

export const VAULT_ONBOARDING_PATH = '/onboarding/vault';
/** App or mail for the codes, right after the address was confirmed */
export const CODE_CHOICE_PATH = '/onboarding/code';
export const VAULT_UNLOCK_PATH = '/login/unlock';

export function needsVaultOnboarding(pathname: string, user: { isAdmin?: boolean; hasIdentity?: boolean } | null): boolean {
  if (!user || user.isAdmin || user.hasIdentity !== false) return false;
  return VAULT_AREAS.some((area) => pathname === area || pathname.startsWith(`${area}/`));
}

/** Where to send a user after login: the vault unlock step, then the target */
export const afterLoginPath = (target: string): string => `${VAULT_UNLOCK_PATH}?redirect=${encodeURIComponent(target)}`;

/** Where the confirmation link of a new account leads: the choice for its codes, then the vault, then the target */
export const afterSignUpPath = (target: string): string => `${CODE_CHOICE_PATH}?redirect=${encodeURIComponent(target)}`;

/** Where a step of the registration may lead; never back into a step of signing in, that would loop */
export const targetAfterSteps = (target: string): string => (/^\/(onboarding|login|register)(\/|\?|$)/.test(target) ? '/dashboard' : target);
