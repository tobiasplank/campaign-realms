/**
 * Pages that need an account. The middleware sends visitors without one to
 * the sign-in, and says so when the sign-in can't be checked just now. Every
 * new page is listed here or among the open ones in
 * `__tests__/protectedPages.test.ts`.
 */
import { PASSWORD_RESET_PATH } from './passwordReset';
import { VAULT_UNLOCK_PATH } from './vaultOnboarding';

const PROTECTED_ROUTES = ['/dashboard', '/campaigns', '/characters', '/catalog', '/assistant', '/join', '/admin', '/settings', '/versions', '/onboarding', VAULT_UNLOCK_PATH, PASSWORD_RESET_PATH];

export const isProtected = (pathname: string): boolean => PROTECTED_ROUTES.some((route) => pathname === route || pathname.startsWith(`${route}/`));
