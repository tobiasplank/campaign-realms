/**
 * Client helpers for <Alert> elements (src/components/base/Alert.astro).
 * The tone is stored in data-tone; global.css styles each tone and shows the
 * matching icon, so callers never juggle color classes.
 */
export type AlertTone = 'success' | 'warning' | 'danger' | 'info';

const hideTimers = new WeakMap<HTMLElement, number>();

export function showAlert(
  target: HTMLElement | string | null,
  message: string,
  tone: AlertTone,
  autoHideMs?: number
): void {
  const el = typeof target === 'string' ? document.getElementById(target) : target;
  if (!el) return;

  const messageEl = el.querySelector<HTMLElement>('[data-alert-message]') ?? el;
  messageEl.textContent = message;
  el.dataset.tone = tone;
  el.hidden = false;

  window.clearTimeout(hideTimers.get(el));
  if (autoHideMs) {
    hideTimers.set(el, window.setTimeout(() => hideAlert(el), autoHideMs));
  }
}

export function hideAlert(target: HTMLElement | string | null): void {
  const el = typeof target === 'string' ? document.getElementById(target) : target;
  if (el) el.hidden = true;
}
