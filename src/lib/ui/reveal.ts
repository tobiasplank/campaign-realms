/**
 * The eye at the end of a password (Input.astro): shows what was typed and
 * hides it again, at the latest when the form is sent, so browsers and
 * password managers meet a password then. Islands: RevealButton.tsx.
 */
function show(button: HTMLElement, on: boolean): void {
  const input = document.getElementById(button.dataset.reveal ?? '');
  if (!(input instanceof HTMLInputElement)) return;
  const { selectionStart, selectionEnd } = input;
  input.type = on ? 'text' : 'password';
  if (document.activeElement === input) input.setSelectionRange(selectionStart, selectionEnd);
  button.setAttribute('aria-pressed', String(on));
}

let watching = false;

/** Once for all passwords of the page */
export function watchReveals(): void {
  if (watching) return;
  watching = true;
  document.addEventListener('click', ({ target }) => {
    const button = target instanceof Element ? target.closest<HTMLElement>('[data-reveal]') : null;
    if (button) show(button, button.getAttribute('aria-pressed') !== 'true');
  });
  // Before the form's own listener reads or sends anything
  document.addEventListener('submit', ({ target }) => {
    if (target instanceof HTMLFormElement) for (const button of target.querySelectorAll<HTMLElement>('[data-reveal][aria-pressed="true"]')) show(button, false);
  }, true);
}
