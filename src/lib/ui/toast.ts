/**
 * Central toast messages for short-lived feedback ("Saved", "Copied",
 * "Request failed"). Persistent hints that ask for action stay inline as
 * <Alert>; status worth keeping on an object stays a <Tag>.
 *
 * showToast() works from Astro scripts and React islands alike: it dispatches
 * a window event that the single <Toaster> in BaseDocument renders.
 * queueToast() survives one page navigation (sessionStorage), for messages
 * that belong to the page a redirect leads to.
 */
import type { AlertTone } from './alert';

export interface ToastDetail {
  message: string;
  tone: AlertTone;
  durationMs: number;
}

export const TOAST_EVENT = 'realm:toast';
/** Same as BUG_REPORT_EVENT in src/lib/feedback/capture.ts (kept apart so toasts stay light) */
const REPORT_EVENT = 'realm:report-bug';
const QUEUE_KEY = 'realm-toast-queue';
const MAX_VISIBLE = 4;

const DEFAULT_DURATION: Record<AlertTone, number> = {
  success: 4000,
  info: 5000,
  warning: 7000,
  danger: 9000,
};

function detailFor(message: string, tone: AlertTone, durationMs?: number): ToastDetail {
  return { message, tone, durationMs: durationMs ?? DEFAULT_DURATION[tone] };
}

export function showToast(message: string, tone: AlertTone = 'success', durationMs?: number): void {
  if (typeof window === 'undefined' || !message) return;
  window.dispatchEvent(new CustomEvent<ToastDetail>(TOAST_EVENT, { detail: detailFor(message, tone, durationMs) }));
}

/** Shows the toast on the next page load (e.g. after a redirect). */
export function queueToast(message: string, tone: AlertTone = 'success', durationMs?: number): void {
  try {
    const queued = readQueue();
    queued.push(detailFor(message, tone, durationMs));
    sessionStorage.setItem(QUEUE_KEY, JSON.stringify(queued.slice(-MAX_VISIBLE)));
  } catch {
    // Storage unavailable (private mode, quota): the message is optional.
  }
}

const TONES: readonly AlertTone[] = ['success', 'info', 'warning', 'danger'];

function readQueue(): ToastDetail[] {
  return parseToastQueue(sessionStorage.getItem(QUEUE_KEY));
}

/** Strict parser for the stored queue; anything malformed is dropped. */
export function parseToastQueue(raw: string | null): ToastDetail[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (entry): entry is ToastDetail =>
        typeof entry === 'object' &&
        entry !== null &&
        typeof (entry as ToastDetail).message === 'string' &&
        TONES.includes((entry as ToastDetail).tone) &&
        typeof (entry as ToastDetail).durationMs === 'number'
    );
  } catch {
    return [];
  }
}

/** Wires the <Toaster> element; called once per page by Toaster.astro. */
export function initToaster(root: HTMLElement, template: HTMLTemplateElement): void {
  const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const remove = (toast: HTMLElement) => {
    if (!toast.isConnected || toast.dataset.leaving) return;
    toast.dataset.leaving = 'true';
    if (prefersReducedMotion) toast.remove();
    else window.setTimeout(() => toast.remove(), 200);
  };

  const render = ({ message, tone, durationMs }: ToastDetail) => {
    const fragment = template.content.cloneNode(true) as DocumentFragment;
    const toast = fragment.firstElementChild as HTMLElement | null;
    if (!toast) return;
    toast.dataset.tone = tone;
    toast.setAttribute('role', tone === 'danger' ? 'alert' : 'status');
    const messageEl = toast.querySelector<HTMLElement>('[data-alert-message]');
    if (messageEl) messageEl.textContent = message;
    toast.querySelector('[data-toast-close]')?.addEventListener('click', () => remove(toast));
    // Error toasts offer "Report bug" to signed-in users (phase F, ReportDialogs.tsx)
    const report = toast.querySelector<HTMLButtonElement>('[data-toast-report]');
    if (report && tone === 'danger' && root.dataset.reportLabel) {
      report.hidden = false;
      report.textContent = root.dataset.reportLabel;
      report.addEventListener('click', () => {
        window.dispatchEvent(new CustomEvent(REPORT_EVENT, { detail: { code: 'toast', message } }));
        remove(toast);
      });
    }

    // Hovering or focusing pauses the timer so the text can be read.
    let timer = window.setTimeout(() => remove(toast), durationMs);
    const pause = () => window.clearTimeout(timer);
    const resume = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => remove(toast), 1500);
    };
    toast.addEventListener('mouseenter', pause);
    toast.addEventListener('focusin', pause);
    toast.addEventListener('mouseleave', resume);
    toast.addEventListener('focusout', resume);

    root.append(toast);
    const visible = [...root.children].filter((child) => !(child as HTMLElement).dataset.leaving);
    for (const extra of visible.slice(0, Math.max(0, visible.length - MAX_VISIBLE))) remove(extra as HTMLElement);
  };

  window.addEventListener(TOAST_EVENT, (event) => render((event as CustomEvent<ToastDetail>).detail));

  try {
    const queued = readQueue();
    sessionStorage.removeItem(QUEUE_KEY);
    queued.forEach(render);
  } catch {
    // No storage, nothing queued.
  }
}
