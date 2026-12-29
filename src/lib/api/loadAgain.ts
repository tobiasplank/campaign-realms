/**
 * A read that failed is made up for. While the live stream stays open nobody
 * would ask again, and the page would go on showing what it knew before. So
 * after a failed read everything on the page loads once more, as after a gap
 * in the stream: soon at first, then less and less often, until a round goes
 * through. The page says so only when it takes longer (StaleBar.astro), also
 * when it is the stream that stays away.
 */

/** Window event when the page may show an old state for a while already, and when that is over: `{ stale }` */
export const STALE_EVENT = 'realm:stale';
/** How long the page tries before it says so */
export const STALE_AFTER_MS = 30_000;
/** The reads of a round start within this time; it went through when all of them have, and none failed */
const ROUND_MS = 10_000;
/** A read of a round without an answer by then counts as failed. Longer than servers and proxies let one wait */
const ANSWER_MAX_MS = 90_000;
const LOOK_MS = 1_000;

const RETRY_FIRST_MS = 5_000;
export const RETRY_MAX_MS = 300_000;
/** Doubles with every try; up to half of it is chance, so pages don't all come back at once after a deploy */
export const retryDelay = (tries: number, random: () => number = Math.random): number => Math.min(RETRY_MAX_MS, RETRY_FIRST_MS * 2 ** Math.min(tries, 16)) * (0.5 + random() / 2);

/** Whether a status says nothing about the request: the server restarts, is busy or out of reach */
export const isPassing = (status: number): boolean => status >= 500 || status === 408 || status === 429;

let loadEverything: (() => void) | null = null;
/** Who loads everything on the page again (realtime/client.ts) */
export function onLoadAgain(run: () => void): void {
  loadEverything = run;
}

/** What may be old, each with the timer that says so: failed reads and lost streams */
const old = new Map<string, ReturnType<typeof setTimeout>>();
const overdue = new Set<string>();
let told = false;

function tell(): void {
  if (told === overdue.size > 0) return;
  told = !told;
  window.dispatchEvent(new CustomEvent(STALE_EVENT, { detail: { stale: told } }));
}

/** `what` may be out of date from now on */
export function markOld(what: string): void {
  if (old.has(what)) return;
  const say = () => {
    overdue.add(what);
    tell();
  };
  old.set(what, setTimeout(say, STALE_AFTER_MS));
}

/** `what` is up to date again */
export function markFresh(what: string): void {
  clearTimeout(old.get(what));
  old.delete(what);
  overdue.delete(what);
  tell();
}

const READS = 'reads';
let tries = 0;
let next: ReturnType<typeof setTimeout> | null = null;
let settling: ReturnType<typeof setTimeout> | null = null;

/** Reads without an answer yet, with the time they started */
const running = new Set<{ at: number }>();
/** A read starts; the returned function says that it is over, however it ended */
export function readBegins(): () => void {
  const read = { at: Date.now() };
  running.add(read);
  return () => void running.delete(read);
}

/** Whether the round that began at `from` went through */
function settle(from: number): void {
  settling = null;
  if ([...running].some(({ at }) => at >= from && at <= from + ROUND_MS)) {
    if (Date.now() - from >= ANSWER_MAX_MS) readFailed();
    else settling = setTimeout(() => settle(from), LOOK_MS);
    return;
  }
  tries = 0;
  markFresh(READS);
}

function round(): void {
  next = null;
  const from = Date.now();
  settling = setTimeout(() => settle(from), ROUND_MS);
  // What fails in it asks for the next round
  loadEverything?.();
}

/** A read got no answer, or one that says nothing (`isPassing`). Returns whether the page makes up for it */
export function readFailed(): boolean {
  if (!loadEverything) return false;
  markOld(READS);
  if (settling !== null) clearTimeout(settling);
  settling = null;
  next ??= setTimeout(round, retryDelay(tries++));
  return true;
}

const madeUpFor = new WeakSet<object>();
/** Marks the error of a read the page makes up for (client.ts) */
export function markMadeUpFor(err: unknown): void {
  if (typeof err === 'object' && err !== null) madeUpFor.add(err);
}
/** Whether the page loads this again by itself and says so when it takes long: a view needs no message of its own */
export const isMadeUpFor = (err: unknown): boolean => typeof err === 'object' && err !== null && madeUpFor.has(err);
