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

/** Whether the sign-in of this page outlasts the browser (auth/staySignedIn.ts); no when nobody can say */
export const staysSignedIn = (): boolean => typeof document !== 'undefined' && document.documentElement?.dataset?.stays !== undefined;

export const hasSessionEnded = (): boolean => ended;

export function announceSessionEnd(): void {
  if (ended || typeof window === 'undefined') return;
  ended = true;
  cryptoMemoryStore.lock();
  window.dispatchEvent(new CustomEvent(SESSION_ENDED_EVENT));
}

/** Window event of each write the server refused because the sign-in ran out; the page keeps what was typed */
export const SIGN_IN_NEEDED_EVENT = 'realm:sign-in-needed';

export function announceSignInNeeded(): void {
  if (!ended && typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(SIGN_IN_NEEDED_EVENT));
}

/** Longest wait for the browser's storage before the page leaves anyway */
const FORGET_MS = 2_000;

/**
 * Takes the content away, removes the stored keys (and tells the other tabs),
 * and goes to the login with the way back to this page. Nothing on the page
 * may hold it back: what was typed can't be saved any more.
 */
export async function leaveEndedPage(forget: () => Promise<void>, wait: (ms: number) => Promise<void> = pause): Promise<void> {
  window.addEventListener('beforeunload', (event) => event.stopImmediatePropagation(), { capture: true });
  document.body.replaceChildren();
  await Promise.race([forget().catch(() => undefined), wait(FORGET_MS)]);
  const { pathname, search, hash } = window.location;
  window.location.replace(`/login?redirect=${encodeURIComponent(`${pathname}${search}${hash}`)}`);
}

const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** Waits before the question is asked again; the last page to hear of the end may be this one */
const ASK_AGAIN_MS = [1_000, 3_000, 10_000, 30_000];

/** 'signedIn' or 'none'; null when the question failed or nobody could tell */
async function askState(ask: () => Promise<Response>): Promise<unknown> {
  try {
    const response = await ask();
    const answer: unknown = response.ok ? await response.json() : null;
    return isObject(answer) && answer.state !== 'unknown' ? answer.state : null;
  } catch {
    return null;
  }
}

/** Removes what the browser keeps of an ended sign-in, unless there is a new one meanwhile; asks a few times while nobody can tell */
export async function forgetIfEnded(ask: () => Promise<Response>, forget: () => Promise<void>, wait: (ms: number) => Promise<void> = pause): Promise<void> {
  let state = await askState(ask);
  for (const ms of ASK_AGAIN_MS) {
    if (state) break;
    await wait(ms);
    state = await askState(ask);
  }
  if (state === 'none') await forget();
}
