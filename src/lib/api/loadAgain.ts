/**
 * A read that failed is made up for. While the live stream stays open nobody
 * would ask again, and the page would go on showing what it knew before. So
 * after a failed read everything on the page loads once more, as after a gap
 * in the stream: soon at first, then less and less often, until a round goes
 * through. The page says so only when it takes longer (StaleBar.astro), also
 * when it is the stream that stays away. It names a lost connection only while
 * the last request got no answer at all; a server that answers with an error is
 * something else.
 */

/** Window event with a `StaleState`: the page may show an old state for a while already, something about that changed, or it is over */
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

export interface StaleState {
  stale: boolean;
  /** Nothing reaches the server */
  offline: boolean;
  /** What the page shows is from then */
  since: number;
}

/** `now`: somebody asked for it, so streams that wait for their next try don't wait any longer */
let loadEverything: ((now: boolean) => void) | null = null;
let askServer: (() => void) | null = null;
/** Who loads everything on the page again, and who finds out whether the server answers (realtime/client.ts) */
export function onLoadAgain(run: (now: boolean) => void, ask?: () => void): void {
  loadEverything = run;
  askServer = ask ?? null;
}

/** What may be old, each with the timer that says so: failed reads and lost streams */
const old = new Map<string, { timer: ReturnType<typeof setTimeout>; since: number }>();
const overdue = new Set<string>();
let told: StaleState = { stale: false, offline: false, since: 0 };
/** Whether the last request got an answer, whatever it said */
let answered = true;

function tell(): void {
  const stale = overdue.size > 0;
  const next: StaleState = stale ? { stale, offline: !answered, since: Math.min(...[...old.values()].map(({ since }) => since)) } : { stale, offline: false, since: 0 };
  if (next.stale === told.stale && next.offline === told.offline && next.since === told.since) return;
  told = next;
  window.dispatchEvent(new CustomEvent<StaleState>(STALE_EVENT, { detail: told }));
}

/** Every request says whether the server answered it (request.ts), a stream that opens as well */
export function serverAnswered(answer: boolean): void {
  answered = answer;
  tell();
}

/** `what` may be out of date, `since` when the page last knew better */
export function markOld(what: string, since = Date.now()): void {
  if (old.has(what)) return;
  const say = () => {
    overdue.add(what);
    tell();
    // A stream does not say why it stays away
    if (what !== READS) askServer?.();
  };
  old.set(what, { timer: setTimeout(say, STALE_AFTER_MS), since });
}

/** `what` is up to date again */
export function markFresh(what: string): void {
  clearTimeout(old.get(what)?.timer);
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

/** The reads of a round follow */
function begin(): void {
  if (next !== null) clearTimeout(next);
  if (settling !== null) clearTimeout(settling);
  next = null;
  const from = Date.now();
  settling = setTimeout(() => settle(from), ROUND_MS);
}

/** Everything loads again for another reason (the stream is back), so a round that waits need not come as well */
export function loadsAnyway(): void {
  if (next !== null) begin();
}

function round(now = false): void {
  begin();
  // What fails in it asks for the next round
  loadEverything?.(now);
}

/** So long the page does not try again at somebody's wish */
export const NOW_EVERY_MS = 5_000;
let lastNow = Number.NEGATIVE_INFINITY;
/** Tries at once instead of waiting for the next round. Returns whether it did */
export function loadNow(): boolean {
  if (Date.now() - lastNow < NOW_EVERY_MS) return false;
  lastNow = Date.now();
  round(true);
  return true;
}

/** A read got no answer, or one that says nothing (`isPassing`). `began`: when it was asked. Returns whether the page makes up for it */
export function readFailed(began?: number): boolean {
  if (!loadEverything) return false;
  markOld(READS, began);
  if (settling !== null) clearTimeout(settling);
  settling = null;
  next ??= setTimeout(() => round(), retryDelay(tries++));
  return true;
}

const madeUpFor = new WeakSet<object>();
/** Marks the error of a read the page makes up for (client.ts) */
export function markMadeUpFor(err: unknown): void {
  if (typeof err === 'object' && err !== null) madeUpFor.add(err);
}
/** Whether the page loads this again by itself and says so when it takes long: a view needs no message of its own */
export const isMadeUpFor = (err: unknown): boolean => typeof err === 'object' && err !== null && madeUpFor.has(err);
