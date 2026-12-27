/**
 * Browser side of an ended sign-in (src/lib/auth/sessionEnd.ts): the page
 * drops its keys at once and sends nothing more (`apiFetch`). OutdatedBar.astro
 * then takes the content away and goes to the login (`leaveEndedPage`).
 */
import { isObject } from '../validate';
import { cryptoMemoryStore } from './memoryStore';

/** Window event fired once when the sign-in of this page has ended */
export const SESSION_ENDED_EVENT = 'realm:session-ended';

let ended = false;

/** The account this page was rendered for (BaseDocument.astro), also while its keys are locked; null when signed out */
export const pageAccount = (): string | null => (typeof document === 'undefined' ? null : (document.documentElement?.dataset?.account ?? null));

export const hasSessionEnded = (): boolean => ended;

export function announceSessionEnd(): void {
  if (ended || typeof window === 'undefined') return;
  ended = true;
  cryptoMemoryStore.lock();
  window.dispatchEvent(new CustomEvent(SESSION_ENDED_EVENT));
}

/** Longest wait for the browser's storage before the page leaves anyway */
const FORGET_MS = 2_000;

/**
 * Takes the content away, removes the stored keys (and tells the other tabs),
 * and goes to the login with the way back to this page. Nothing on the page
 * may hold it back: what was typed can't be saved any more.
 */
export async function leaveEndedPage(forget: () => Promise<void>, wait: (ms: number) => Promise<void> = (ms) => new Promise((resolve) => setTimeout(resolve, ms))): Promise<void> {
  window.addEventListener('beforeunload', (event) => event.stopImmediatePropagation(), { capture: true });
  document.body.replaceChildren();
  await Promise.race([forget().catch(() => undefined), wait(FORGET_MS)]);
  const { pathname, search, hash } = window.location;
  window.location.replace(`/login?redirect=${encodeURIComponent(`${pathname}${search}${hash}`)}`);
}

/** Removes what the browser keeps of an ended sign-in, unless there is a new one meanwhile or nobody can tell */
export async function forgetIfEnded(ask: () => Promise<Response>, forget: () => Promise<void>): Promise<void> {
  const response = await ask();
  const answer: unknown = response.ok ? await response.json() : null;
  if (isObject(answer) && answer.state === 'none') await forget();
}
