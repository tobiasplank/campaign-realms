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

/** A search holds nothing that could be lost; the search of a choice (combobox) belongs to its form */
const FIELDS = 'input:not([type="checkbox"], [type="radio"], [type="button"], [type="search"]:not([role="combobox"])), textarea, select, [role="combobox"], [contenteditable="true"]';

export interface Watch {
  end: () => void;
  /** Another window, which the member came back to, asks this one: also while it is not shown, and once a field here is left */
  ask: () => void;
}

/** `look` answers false when it did not reach the server */
export function whenBack(look: () => Promise<boolean>): Watch {
  const page = document;
  /** A field has the focus or a dialog is open; where nobody sees the page, nobody is filling it in */
  const isEditing = () => page.visibilityState === 'visible' && (!!page.activeElement?.matches(FIELDS) || page.querySelector('dialog[open]') !== null);
  /** Asked for by another window */
  let other = false;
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
    if (!due || (page.visibilityState !== 'visible' && !other) || isEditing()) return;
    due = false;
    asked = Date.now();
    if (await look()) {
      other = due;
      return;
    }
    if (tries++ < RETRIES) {
      due = true;
      later(RETRY_MS);
    } else {
      asked = 0;
      other = false;
    }
  };
  const onVisible = () => {
    if (page.visibilityState !== 'visible') {
      if (due && other) void ask();
      return;
    }
    if (Date.now() - asked < AGAIN_MS) return;
    due = true;
    tries = 0;
    void ask();
  };
  const onLeft = () => {
    if (due) later(LEFT_MS);
  };
  page.addEventListener('visibilitychange', onVisible);
  page.addEventListener('focusout', onLeft);
  // A dialog's `close` does not bubble
  page.addEventListener('close', onLeft, true);
  const end = () => {
    due = false;
    if (timer !== null) window.clearTimeout(timer);
    page.removeEventListener('visibilitychange', onVisible);
    page.removeEventListener('focusout', onLeft);
    page.removeEventListener('close', onLeft, true);
  };
  return {
    end,
    ask: () => {
      due = other = true;
      tries = 0;
      void ask();
    },
  };
}
