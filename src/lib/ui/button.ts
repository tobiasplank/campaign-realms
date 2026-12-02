/**
 * Toggles the busy state of a Button rendered with `loadingLabel`
 * (see src/components/base/Button.astro): swaps .btn-text / .btn-loading
 * and disables the button while busy.
 */
export function setButtonBusy(button: HTMLButtonElement | null | undefined, busy: boolean): void {
  if (!button) return;
  button.disabled = busy;
  button.setAttribute('aria-busy', String(busy));
  button.querySelector('.btn-text')?.classList.toggle('hidden', busy);
  button.querySelector('.btn-loading')?.classList.toggle('hidden', !busy);
}
