/**
 * Where the browser keeps how often campaign areas are opened (menuUse.ts),
 * and forgetting it. A file of its own because every page with the profile
 * menu needs only this part.
 */
export const MENU_USE_KEY = 'realm:menu-use';
/** Order of the running visit, in this tab only */
export const MENU_VISIT_KEY = 'realm:menu-visit';

/** Signing out or switching the setting off */
export function forgetMenuUse(): void {
  try {
    localStorage.removeItem(MENU_USE_KEY);
    sessionStorage.removeItem(MENU_VISIT_KEY);
  } catch {
    // Storage unavailable: nothing was stored either
  }
}
