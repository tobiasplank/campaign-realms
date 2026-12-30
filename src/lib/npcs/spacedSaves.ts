/**
 * Stores values of one section that change in quick succession (plan
 * 20261229_plan_npc_like_characters.md, section 4.1): the server takes one
 * save per section and second, so only the newest value waits and goes next.
 * What only the connection or a busy server stopped is tried again.
 */
import { isPassing } from '../api/loadAgain';
import { isObject } from '../validate';

const SPACE_MS = 1100;
/** Before each further try of what could not be sent; after the last one it is given up */
const AGAIN_MS = [SPACE_MS, 2_000, 5_000, 15_000, 30_000];

export interface SectionStore<T, H> {
  /** `leaving`: the page may be gone before the answer comes */
  save: (value: T, handle: H, leaving: boolean) => Promise<H>;
  /** What is stored now; asked when a save may have worked without an answer */
  read: () => Promise<{ value: T; handle: H } | null>;
}

export interface SpacedSaves<T, H> {
  /** `handle`: the stored state the page shows; counts only while nothing is on its way */
  put: (value: T, handle: H, store: SectionStore<T, H>) => void;
  /** The page is left or put away (true): what waits goes out now */
  leave: (leaving: boolean) => void;
}

const statusOf = (err: unknown): number | null => (isObject(err) && typeof err.status === 'number' ? err.status : null);

/**
 * `done` runs once nothing is left, `failed` before it; what waited behind a
 * failed save is given up with it, as it stood on the same state.
 */
export function spacedSaves<T, H>(
  same: (a: T, b: T) => boolean,
  done: () => void,
  failed: (err: unknown) => void,
  wait: (ms: number) => Promise<void> = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
): SpacedSaves<T, H> {
  let next: { value: T; store: SectionStore<T, H> } | null = null;
  let running = false;
  let leaving = false;
  let wake: (() => void) | null = null;
  let rested: Promise<void> = Promise.resolve();

  const pause = async () => {
    if (leaving) return;
    await Promise.race([rested, new Promise<void>((resolve) => (wake = resolve))]);
    wake = null;
  };

  const run = async (first: H) => {
    let handle = first;
    let failures = 0;
    /** Sent without an answer: the server may hold one of them */
    let unsure: T[] = [];
    while (next) {
      await pause();
      const { value, store } = next;
      next = null;
      let rest = SPACE_MS;
      try {
        handle = await store.save(value, handle, leaving);
        failures = 0;
        unsure = [];
      } catch (err) {
        const status = statusOf(err);
        const stored = status === 409 && unsure.length > 0 ? await store.read().catch(() => null) : null;
        if (stored && unsure.some((sent) => same(sent, stored.value))) {
          handle = stored.handle;
          unsure = [];
          next ??= { value, store };
        } else if ((status === null || isPassing(status)) && failures < AGAIN_MS.length) {
          // The server refused a 429 for certain
          if (status !== 429) unsure.push(value);
          rest = AGAIN_MS[failures++];
          next ??= { value, store };
        } else {
          next = null;
          failed(err);
        }
      }
      rested = wait(rest);
    }
    running = false;
    done();
  };

  return {
    put: (value, handle, store) => {
      next = { value, store };
      if (running) return;
      running = true;
      void run(handle);
    },
    leave: (now) => {
      leaving = now;
      if (now) wake?.();
    },
  };
}
