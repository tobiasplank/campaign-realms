/**
 * Opening and leaving native dialogs (redesign foundation, plan
 * documentation/20261230_plan_redesign_foundation.md), the same for all.
 */
import type { SheetGuard } from './sheetInput';
import { sheetSwipe } from './sheetSwipe';

/** Dialogs that can be swiped away already; they stay in the page while closed */
const swiped = new WeakSet<HTMLDialogElement>();

/** Closes it as Escape does: the page may ask first */
const leave = (dialog: HTMLDialogElement) => {
  if (dialog.dispatchEvent(new Event('cancel', { cancelable: true }))) dialog.close();
};

export interface SwipedSheet {
  stop: () => void;
  /** For other ways to leave a sheet by mistake: what asks before it closes, null where it may close at once */
  question: () => (() => void) | null;
}

/** A sheet that can be swiped away and asks before that loses anything (`choices`: sheetInput.ts, which loads with the first sheet) */
export function swipeAway(sheet: HTMLElement, choices: boolean, close: () => void): SwipedSheet {
  let guard: SheetGuard | null = null;
  let stopped = false;
  import('./sheetInput').then(
    ({ sheetInput }) => {
      if (!stopped) guard = sheetInput(sheet, choices, close);
    },
    (err: unknown) => console.error('[ui] Loading the watch over a sheet failed:', err),
  );
  const stop = sheetSwipe(sheet, close, () => guard);
  return {
    stop: () => {
      stopped = true;
      stop();
      guard?.stop();
    },
    question: () => (guard?.isChanged() && sheet.querySelector('.realm-sheet-grip')?.getClientRects().length ? guard.ask : null),
  };
}

/**
 * Shows the dialog and starts at its heading, or at the dialog itself where
 * no heading names it. The browser alone would start at the first button, and
 * the close button stood there with the ring of the keyboard focus; from the
 * heading the first Tab leads to it.
 */
export function openModal(dialog: HTMLDialogElement): void {
  if (dialog.open) return;
  dialog.showModal();
  if (!swiped.has(dialog)) {
    swiped.add(dialog);
    swipeAway(dialog, true, () => leave(dialog));
  }
  const start = document.getElementById(dialog.getAttribute('aria-labelledby') ?? '') ?? dialog;
  start.tabIndex = -1;
  start.dataset.dialogStart = '';
  start.focus({ preventScroll: true });
}

interface CancelEvent {
  target: unknown;
  currentTarget: unknown;
  preventDefault: () => void;
}

/**
 * `onCancel` of an island's dialog: Escape asks the page to close it. React
 * hands the event on to the dialogs around the one it came from, and file
 * inputs send it too: a dialog closes only for its own, so a question above
 * it closes alone.
 */
export const ownCancel = (close: () => void) => (event: CancelEvent) => {
  if (event.target !== event.currentTarget) return;
  event.preventDefault();
  close();
};
