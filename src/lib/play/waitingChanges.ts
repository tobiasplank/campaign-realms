/**
 * When a page of the campaign takes over what DM roles changed in the values
 * of an own character (hit points, conditions, slots), without its sheet
 * being open (src/components/campaign/workspace/OwnValues.tsx). One window of
 * the browser stores a character (the lock of usePlayState.ts): where the
 * sheet or the fight is open, that page does it. Looks again until nothing
 * waits any more, because that page may close before it has stored them.
 */

/** The window the owner looks at goes first, so the toast stands there */
export const START_MS = 1_000;
export const HIDDEN_START_MS = 3_000;
/** After a try, or while another page has the character; the first one is short because a page being left lets go of it at once; the last one repeats */
export const AGAIN_MS = [2_000, 10_000, 30_000, 120_000, 300_000] as const;

interface WaitingChanges {
  /** Asks the server whether changes wait */
  waits: () => Promise<boolean>;
  /** Another page of this browser stores the character */
  elsewhere: () => Promise<boolean>;
  /** Takes over what waits; done when it is stored, or when it did not work out */
  takeOver: () => Promise<void>;
}

/** `look` is called for every signal; one pass at a time, and a signal ends the wait between two */
export function watchChanges({ waits, elsewhere, takeOver }: WaitingChanges): { look: () => void; stop: () => void } {
  let running = false;
  let again = false;
  let here = true;
  let wake = () => {};
  const pause = (ms: number) =>
    new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, ms);
      wake = () => {
        clearTimeout(timer);
        resolve();
      };
    });
  const run = async () => {
    running = true;
    let tries = 0;
    while (again && here) {
      await new Promise((resolve) => setTimeout(resolve, document.hidden ? HIDDEN_START_MS : START_MS));
      again = false;
      let left = true;
      try {
        left = here && (await waits());
        if (left && here && !(await elsewhere())) await takeOver();
      } catch (err) {
        // Nobody asked for it, so nothing is said: the changes wait on the server
        console.error('[play] Taking over changes of a DM role failed:', err);
      }
      if (!left || !here) continue;
      if (!again) await pause(AGAIN_MS[Math.min(tries++, AGAIN_MS.length - 1)]);
      again = true;
    }
    running = false;
  };
  return {
    look: () => {
      again = true;
      if (running) wake();
      else void run();
    },
    stop: () => {
      here = false;
      wake();
    },
  };
}
