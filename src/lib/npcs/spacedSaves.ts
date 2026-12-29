/**
 * Stores values of one section that change in quick succession (plan
 * 20261229_plan_npc_like_characters.md, section 4.1): the server takes one
 * save per section and second, so only the newest value waits and goes next.
 */
import { isObject } from '../validate';

const SPACE_MS = 1100;
const TRIES = 4;

export interface SpacedSaves<T, H> {
  /** `handle`: the stored state the page shows; counts only while nothing is on its way */
  put: (value: T, handle: H, save: (value: T, handle: H) => Promise<H>) => void;
  /** Whether something is not stored yet */
  open: () => boolean;
}

/** `done` runs once nothing is left, `failed` before it; what waited behind a failed save is given up with it, as it stood on the same state */
export function spacedSaves<T, H>(done: () => void, failed: (err: unknown) => void, wait: (ms: number) => Promise<void> = (ms) => new Promise((resolve) => setTimeout(resolve, ms))): SpacedSaves<T, H> {
  let next: { value: T; save: (value: T, handle: H) => Promise<H> } | null = null;
  let running = false;
  let rested: Promise<void> = Promise.resolve();

  const run = async (first: H) => {
    let handle = first;
    let refused = 0;
    while (next) {
      await rested;
      const { value, save } = next;
      next = null;
      try {
        handle = await save(value, handle);
        refused = 0;
      } catch (err) {
        if (!isObject(err) || err.status !== 429 || ++refused >= TRIES) {
          next = null;
          failed(err);
        } else next ??= { value, save };
      }
      rested = wait(SPACE_MS);
    }
    running = false;
    done();
  };

  return {
    put: (value, handle, save) => {
      next = { value, save };
      if (running) return;
      running = true;
      void run(handle);
    },
    open: () => running,
  };
}
