/**
 * An error right below its field (Input.astro, CodeField): said once, marked
 * at the input and gone with the next change. With an empty text the input is
 * only marked, because the page says elsewhere what is wrong.
 */
export function setFieldError(id: string, message: string | null): void {
  const input = document.getElementById(id);
  const line = document.getElementById(`${id}-error`);
  const text = line?.querySelector('span');
  if (!(input instanceof HTMLInputElement) || !line || !text) return;
  text.textContent = message ?? '';
  line.hidden = !message;
  if (message === null) {
    input.removeAttribute('aria-invalid');
    if (input.getAttribute('aria-describedby') === line.id) input.removeAttribute('aria-describedby');
    return;
  }
  input.setAttribute('aria-invalid', 'true');
  // A hint stays the description; the error is announced by itself
  if (!input.hasAttribute('aria-describedby')) input.setAttribute('aria-describedby', line.id);
  line.setAttribute('role', 'alert');
  input.focus();
  input.addEventListener('input', () => setFieldError(id, null), { once: true });
}
