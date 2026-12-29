/**
 * Tells a press that follows the one before too quickly to be meant for what
 * the button does by now: the minus of a `NumberStepper` turns into a trash
 * can, after a removal the next row's trash can moves under the pointer, and a
 * `ConfirmButton` asks its question in place.
 * The time counts, not only the browser's own count of clicks (`detail`),
 * because two quick taps on a phone often count as single ones.
 */
export const QUICK_MS = 500;

/** Asked at every press, also at those that remove nothing; one for the whole page */
export function quickPresses(): (press: { timeStamp: number; detail: number }) => boolean {
  let before = -Infinity;
  return ({ timeStamp, detail }) => {
    const quick = timeStamp - before < QUICK_MS || detail > 1;
    before = timeStamp;
    return quick;
  };
}
