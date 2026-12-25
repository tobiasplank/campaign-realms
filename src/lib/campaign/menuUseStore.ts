/**
 * Where the browser keeps how often campaign areas are opened (menuUse.ts),
 * and forgetting it. A file of its own because every page with the profile
 * menu needs only this part.
 */
export const MENU_USE_KEY = 'realm:menu-use';
/** Order of the running visit, in this tab only */
export const MENU_VISIT_KEY = 'realm:menu-visit';

let forgotten = false;

/**
 * The counts were deleted while this page was open: it counts nothing until it
 * loads again. After signing out nothing counts until the keys are unlocked again.
 */
export const menuUseForgotten = (): boolean => forgotten || localStorage.getItem(MENU_USE_KEY) === '';

/** Switching the setting off */
export function forgetMenuUse(): void {
  try {
    sessionStorage.removeItem(MENU_VISIT_KEY);
    // Other tabs hear only of changes, so an empty value goes first where nothing was counted yet
    localStorage.setItem(MENU_USE_KEY, '');
    localStorage.removeItem(MENU_USE_KEY);
  } catch {
    // Storage unavailable: nothing was stored either
  }
}

/**
 * Signing out. The empty value stays: other tabs load again when the keys are
 * locked, sometimes before the server has ended the session, and would count anew.
 */
export function endMenuUse(): void {
  try {
    sessionStorage.removeItem(MENU_VISIT_KEY);
    localStorage.setItem(MENU_USE_KEY, '');
  } catch {
    // Storage unavailable: nothing was stored either
  }
}

/** Signed in again: the steps that ask for the vault password, which nobody passes signed out */
export function resumeMenuUse(): void {
  try {
    if (localStorage.getItem(MENU_USE_KEY) === '') localStorage.removeItem(MENU_USE_KEY);
  } catch {
    // Storage unavailable: nothing is counted anyway
  }
}

/** Follows deletions in other tabs, and those a page missed while it loaded or rested in the browser's history */
export function followMenuUse(): void {
  const forget = () => {
    forgotten = true;
    try {
      sessionStorage.removeItem(MENU_VISIT_KEY);
    } catch {
      // Storage unavailable: nothing was stored either
    }
  };
  try {
    if (localStorage.getItem(MENU_USE_KEY) === '') sessionStorage.removeItem(MENU_VISIT_KEY);
  } catch {
    // Storage unavailable: nothing was stored either
  }
  window.addEventListener('storage', ({ key, newValue }) => {
    if ((key === MENU_USE_KEY || key === null) && !newValue) forget();
  });
  window.addEventListener('pageshow', ({ persisted }) => {
    try {
      if (persisted && !localStorage.getItem(MENU_USE_KEY)) forget();
    } catch {
      forget();
    }
  });
}
