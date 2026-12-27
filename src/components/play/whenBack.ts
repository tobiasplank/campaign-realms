/**
 * Tells a page that the member came back to it (another tab, a phone taken
 * out of the pocket), so it can ask whether another device changed what it
 * shows. Asks seldom, and never while something is being filled in: what
 * someone types stands on what they saw.
 */

/** Whoever switches back and forth is not asked for again within this time */
const AGAIN_MS = 30_000;
/** A phone just woken up may have no network yet */
const RETRY_MS = 5_000;
const RETRIES = 2;
/** What a field stores when it is left comes first */
const LEFT_MS = 300;

const FIELDS = 'input:not([type="checkbox"], [type="radio"], [type="button"]), textarea, select, [contenteditable="true"]';

/** A field has the focus or a dialog is open */
export const isEditing = (): boolean => !!document.activeElement?.matches(FIELDS) || document.querySelector('dialog[open]') !== null;

/** `look` answers false when it did not reach the server. Returns what ends it */
export function whenBack(look: () => Promise<boolean>): () => void {
  let asked = Date.now();
  let due = false;
  let tries = 0;
  let timer: number | null = null;
  const later = (ms: number) => {
    if (timer !== null) window.clearTimeout(timer);
    timer = window.setTimeout(() => void ask(), ms);
  };
  const ask = async () => {
    timer = null;
    if (!due || document.visibilityState !== 'visible' || isEditing()) return;
    due = false;
    asked = Date.now();
    if (await look()) return;
    if (tries++ < RETRIES) {
      due = true;
      later(RETRY_MS);
    } else asked = 0;
  };
  const onVisible = () => {
    if (document.visibilityState !== 'visible' || Date.now() - asked < AGAIN_MS) return;
    due = true;
    tries = 0;
    void ask();
  };
  const onLeft = () => {
    if (due) later(LEFT_MS);
  };
  document.addEventListener('visibilitychange', onVisible);
  document.addEventListener('focusout', onLeft);
  // A dialog's `close` does not bubble
  document.addEventListener('close', onLeft, true);
  return () => {
    due = false;
    if (timer !== null) window.clearTimeout(timer);
    document.removeEventListener('visibilitychange', onVisible);
    document.removeEventListener('focusout', onLeft);
    document.removeEventListener('close', onLeft, true);
  };
}
