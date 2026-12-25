/**
 * The way to the unlock step (/login/unlock) and back (plan
 * 20261221_plan_next_stage/04_audit_speed_and_structure.md, FB-1). The vault
 * password is asked for only there and in the vault setup, never inside a
 * page.
 *
 * A page that finds the keys locked goes to that step by itself, once: whoever
 * comes back without unlocking sees a notice with a button instead of being
 * sent away again. A page on which somebody has typed or pressed something is
 * never left: the step opens in a tab of its own, and unlocking there opens
 * this page too (BroadcastChannel in identitySession.ts), so nothing typed is
 * lost.
 */
import { resolveBackTarget } from './backTarget';

const UNLOCK_PATH = '/login/unlock';
/** Per tab: the step was offered and the keys were not unlocked since */
const ASKED_KEY = 'realm-unlock-asked';
/** Marks buttons that only lead to the step, so pressing one doesn't count as work on the page */
export const UNLOCK_BUTTON_ATTRIBUTE = 'data-unlock-step';

type TabStore = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function tabStore(): TabStore | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

/** Address of the step with the way back to `from` (path, query and hash) */
export const unlockHref = (from: Pick<Location, 'pathname' | 'search' | 'hash'>): string => `${UNLOCK_PATH}?redirect=${encodeURIComponent(`${from.pathname}${from.search}${from.hash}`)}`;

/** Whether this address is a step of signing in or setting up; it is loaded again as it is, never through itself */
export const isEntryStep = (pathname: string): boolean => /^\/(?:login|onboarding|register)(?:\/|$)/.test(pathname);

/** Whether a page with locked keys may go to the step by itself; asks at most once */
export function claimUnlockRedirect(used: boolean, store: TabStore | null): boolean {
  // Without storage nobody could tell a second visit from the first (endless loop)
  if (used || !store) return false;
  try {
    if (store.getItem(ASKED_KEY) !== null) return false;
    store.setItem(ASKED_KEY, '1');
    return true;
  } catch {
    return false;
  }
}

/** The keys are open: the next lock may lead to the step again */
export function forgetUnlockRedirect(store: TabStore | null = tabStore()): void {
  try {
    store?.removeItem(ASKED_KEY);
  } catch {
    // storage blocked
  }
}

let used = false;
let leaving = false;

/** Notices typing and pressed buttons (called by BaseDocument) */
export function watchPageUse(): void {
  const note = (event: Event) => {
    if (event.type === 'click') {
      const button = event.target instanceof Element ? event.target.closest('button, input, [role="button"]') : null;
      if (!button || button.hasAttribute(UNLOCK_BUTTON_ATTRIBUTE)) return;
    }
    used = true;
  };
  for (const type of ['input', 'change', 'click']) document.addEventListener(type, note, { capture: true });
}

/** Whether something typed or chosen on this page could be lost */
export const pageInUse = (): boolean => used;

/** Goes to the unlock step when this page may; false when it stays */
export function redirectToUnlock(): boolean {
  // Several islands ask at the same time; the first one already left
  if (leaving) return true;
  if (!claimUnlockRedirect(used, tabStore())) return false;
  leaving = true;
  // The step becomes the referrer of the page afterwards, so "Back to ..." is settled now
  resolveBackTarget('');
  window.location.replace(unlockHref(window.location));
  return true;
}

/** The button of the notice: this tab when nothing can be lost, otherwise a new one */
export function openUnlockStep(): void {
  if (used) window.open(`${UNLOCK_PATH}?tab=1`, '_blank');
  else window.location.assign(unlockHref(window.location));
}
