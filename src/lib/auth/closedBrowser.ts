/**
 * Ends a sign-in without "Keep me signed in" once its browser was closed, also
 * when the browser brings the tabs and their cookies back (staySignedIn.ts).
 *
 * Every open page holds a lock, which the browser drops when the page goes, and
 * writes down once a minute, and when it is left, that it was open. A page that
 * starts while no other one is open, more than five minutes after the last one
 * was, signs out and drops the keys. Reloads, links and further tabs start
 * right after another page or beside one, so they never do.
 *
 * Only on computers: phones close the browser in the background as they like.
 * Whatever can't be told keeps the sign-in, which the server ends after 24
 * hours without use at the latest.
 */
import { apiFetch } from '../api/request';
import { announceSessionEnd } from '../crypto/sessionEnd';
import { obj, num, parseWire, str } from '../api/wire';

/** Shared with the page's head, which hides a page that will probably leave (BaseDocument.astro) */
export const LAST_OPEN_KEY = 'campaign-realms.last-open';
export const CLOSED_AFTER_MS = 5 * 60 * 1000;
const LOCK = 'campaign-realms.open-page';
const BEAT_MS = 60 * 1000;

const lastOpenWire = obj({ of: str, at: num });

/** Whether the pages of this sign-in were all gone for a while. Another sign-in, or none, says nothing about this one */
export function wasClosed(stored: string | null, signIn: string, now: number): boolean {
  if (!stored) return false;
  try {
    const last = parseWire(lastOpenWire, JSON.parse(stored));
    return last !== null && last.of === signIn && now - last.at > CLOSED_AFTER_MS;
  } catch {
    return false;
  }
}

type Device = Pick<Navigator, 'userAgent' | 'platform' | 'maxTouchPoints'>;

/** Not a phone or tablet; an iPad calls itself a Mac, but no Mac has a touch screen */
export const isComputer = ({ userAgent, platform, maxTouchPoints }: Device): boolean => !/Android|iPhone|iPad|iPod|Mobile/i.test(userAgent) && !(platform.startsWith('Mac') && maxTouchPoints > 1);

/** Whether the browser itself put this tab to sleep and now loads it again; not every browser says so */
const wasAsleep = (): boolean => 'wasDiscarded' in document && document.wasDiscarded === true;

/** Notes that a page is open, for as long as it is */
function stayOpen(signIn: string): void {
  let leave: (() => void) | null = null;
  const note = () => {
    try {
      localStorage.setItem(LAST_OPEN_KEY, JSON.stringify({ of: signIn, at: Date.now() }));
    } catch {
      // Storage full or blocked: the server's 24 hours stay
    }
  };
  const open = () => {
    note();
    if (leave) return;
    const gone = new Promise<void>((resolve) => (leave = resolve));
    navigator.locks.request(LOCK, { mode: 'shared' }, () => gone).catch(() => undefined);
  };
  open();
  window.setInterval(note, BEAT_MS);
  document.addEventListener('visibilitychange', note);
  window.addEventListener('pagehide', () => {
    note();
    // A page that holds a lock could not come back with "Back"
    leave?.();
    leave = null;
  });
  window.addEventListener('pageshow', ({ persisted }) => {
    if (persisted) open();
  });
}

/** A page without such a sign-in, as after signing out, leaves no trace of an earlier one */
function forgetLastOpen(): void {
  try {
    localStorage.removeItem(LAST_OPEN_KEY);
  } catch {
    // Storage blocked: nothing is kept there either
  }
}

/** Called once by every page (BaseDocument.astro); `signIn` names a sign-in that ends with its browser */
export async function watchClosedBrowser(signIn: string | undefined): Promise<void> {
  // The page's head may have hidden the page without knowing any of this
  const show = () => (document.documentElement.style.visibility = '');
  if (!signIn) forgetLastOpen();
  if (!signIn || !('locks' in navigator) || !isComputer(navigator)) return void show();
  try {
    if (wasClosed(localStorage.getItem(LAST_OPEN_KEY), signIn, Date.now()) && !wasAsleep()) {
      const { held = [] } = await navigator.locks.query();
      if (!held.some(({ name }) => name === LOCK)) {
        const response = await apiFetch('/api/auth/logout', { method: 'POST', headers: { Accept: 'application/json' } });
        // It stays hidden until the login is there
        if (response.ok) return announceSessionEnd();
        console.error('[session] Ending the sign-in of a closed browser failed:', response.status);
      }
    }
    stayOpen(signIn);
  } catch (err) {
    console.error('[session] Watching the open pages failed:', err instanceof Error ? err.name : 'unknown');
  }
  show();
}
