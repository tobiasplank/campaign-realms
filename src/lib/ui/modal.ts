/**
 * Opening and leaving native dialogs (redesign foundation, plan
 * documentation/20261230_plan_redesign_foundation.md), the same for all.
 */

/**
 * Shows the dialog and starts at its heading, or at the dialog itself where
 * no heading names it. The browser alone would start at the first button, and
 * the close button stood there with the ring of the keyboard focus; from the
 * heading the first Tab leads to it.
 */
export function openModal(dialog: HTMLDialogElement): void {
  if (dialog.open) return;
  dialog.showModal();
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
