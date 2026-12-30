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
import { isPageOutdated } from '../versions/outdated';
import type { AlertTone } from './alert';
import { failureOf } from './serverMessage';

/** Window event: something the messages must not cover (`data-keep-clear`) came onto the page, so they look for their place again */
export const PLACE_TOASTS = 'realm:place-toasts';

export interface ToastDetail {
  message: string;
  tone: AlertTone;
  /** 0 keeps the toast until it is closed or its action runs */
  durationMs: number;
  /** Takes the action back (button "Undo"); only for live toasts, never queued */
  undo?: () => void | Promise<void>;
  /** Runs once when an undo toast leaves without "Undo" (timer, close, making room): the action becomes final */
  settle?: () => void;
  /** Another action with its own (translated) label, e.g. a re-roll (M9); runs once and closes the toast */
  action?: { label: string; run: () => void };
  /** The reader closed a lasting toast or used its action, so it need not be said again */
  read?: () => void;
  /** What a lasting toast is about: a newer one about the same takes its place, `dismissToast` closes it */
  topic?: string;
}

export const TOAST_EVENT = 'realm:toast';
const DISMISS_EVENT = 'realm:toast-dismiss';
/** Same as BUG_REPORT_EVENT in src/lib/feedback/capture.ts (kept apart so toasts stay light) */
const REPORT_EVENT = 'realm:report-bug';
const QUEUE_KEY = 'realm-toast-queue';
const MAX_VISIBLE = 4;
/** Longer messages keep their full width, their buttons stand below */
const STACKED_FROM = 90;

/** After the focus was in a toast, or the toaster moved from under the pointer, at least this much time is left */
const LEFT_MIN = 5000;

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

/** A caught error: the server's text or the dictionary `fallback`, in the tone that fits it (`failureOf`) */
export function showFailure(err: unknown, fallback: string, shown?: boolean): void {
  const { text, tone } = failureOf(err, fallback, shown);
  showToast(text, tone);
}

/** The messages about rolls that may still stand, each with a topic of its own */
const rolls: string[] = [];

/** Dice results: the same stack at the bottom right (the dice tray sits at the bottom left) */
export function showRollToast(message: string, tone: AlertTone = 'success'): void {
  if (typeof window === 'undefined' || !message) return;
  const topic = `roll:${rolls.length}`;
  rolls.push(topic);
  window.dispatchEvent(new CustomEvent<ToastDetail>(TOAST_EVENT, { detail: { ...detailFor(message, tone), topic } }));
}

/** Those about rolls go once a newer roll shows on its card */
export function dismissRollToasts(): void {
  for (const topic of rolls.splice(0)) dismissToast(topic);
}

/** How long a toast with "Undo" stays, so there is time to take the action back */
const UNDO_DURATION = 10_000;

/** Feedback for an action that can be taken back: the toast has an "Undo" button running `undo`. With a `topic` only the newest about it stands */
export function showUndoToast(message: string, undo: () => void | Promise<void>, tone: AlertTone = 'success', settle?: () => void, topic?: string): void {
  if (typeof window === 'undefined' || !message) return;
  window.dispatchEvent(new CustomEvent<ToastDetail>(TOAST_EVENT, { detail: { ...detailFor(message, tone, UNDO_DURATION), undo, ...(settle ? { settle } : {}), ...(topic ? { topic } : {}) } }));
}

/** Feedback with one follow-up action (button `label`); the toast stays as long as an undo toast */
export function showActionToast(message: string, action: { label: string; run: () => void }, tone: AlertTone = 'success'): void {
  if (typeof window === 'undefined' || !message) return;
  window.dispatchEvent(new CustomEvent<ToastDetail>(TOAST_EVENT, { detail: { ...detailFor(message, tone, UNDO_DURATION), action } }));
}

/** A toast that stays until it is closed or its action runs, e.g. "Reload" after a deploy (S0b) */
export function showLastingToast(message: string, action: { label: string; run: () => void } | null, tone: AlertTone = 'info', topic?: string, read?: () => void): void {
  if (typeof window === 'undefined' || !message) return;
  window.dispatchEvent(new CustomEvent<ToastDetail>(TOAST_EVENT, { detail: { ...detailFor(message, tone, 0), ...(action ? { action } : {}), ...(topic ? { topic } : {}), ...(read ? { read } : {}) } }));
}

/** Closes the toast about a topic once what it says is no longer true */
export function dismissToast(topic: string): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent<string>(DISMISS_EVENT, { detail: topic }));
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

interface Said {
  message: string;
  tone?: string;
  topic?: string;
}

/** Whether a lasting toast repeats the one still standing. Two topics never do: equal words may be about two things (two maps of one name) */
export function saysTheSame(standing: Said, next: Said): boolean {
  return standing.message === next.message && standing.tone === next.tone && standing.topic === next.topic;
}

/** Wires the <Toaster> element; called once per page by Toaster.astro. */
export function initToaster(root: HTMLElement, template: HTMLTemplateElement): void {
  const list = root.querySelector<HTMLElement>('[data-toast-list]');
  if (!list) return;
  // Timers that a pointer or the focus stopped; a move takes both away
  const paused = new Map<HTMLElement, () => void>();
  const onMove = () => {
    for (const toast of list.children) if (toast instanceof HTMLElement) toast.dataset.moved = 'true';
    for (const resume of [...paused.values()]) resume();
  };
  // Loaded after the page, so it costs no page its start; a dialog opened before is found then
  const late = import('./toastHost').then(
    ({ followDialogs }) => followDialogs(root, list, onMove),
    () => {
      console.error('[toast] What places messages and reads them out did not load');
      list.setAttribute('aria-live', 'polite');
      return null;
    },
  );
  const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Undo toasts whose action becomes final once they leave without "Undo"
  const settlers = new WeakMap<HTMLElement, () => void>();
  const remove = (toast: HTMLElement) => {
    if (toast.parentElement !== list || toast.dataset.leaving) return;
    paused.delete(toast);
    toast.dataset.leaving = 'true';
    const settle = settlers.get(toast);
    settlers.delete(toast);
    settle?.();
    if (prefersReducedMotion) toast.remove();
    else window.setTimeout(() => toast.remove(), 200);
    void late.then((host) => host?.changed());
  };

  const dismiss = (topic: string) => {
    for (const toast of [...list.children]) if (toast instanceof HTMLElement && toast.dataset.topic === topic) remove(toast);
  };

  const render = (detail: ToastDetail) => {
    if (detail.topic) dismiss(detail.topic);
    // An outdated page fails because it is outdated: neither "try again" nor a bug report would help
    const refused = detail.tone === 'danger' && isPageOutdated() && root.dataset.outdatedLabel;
    const { message, tone, durationMs, undo, settle, action, read }: ToastDetail = refused ? { ...detail, message: refused, tone: 'warning' } : detail;
    const fragment = template.content.cloneNode(true) as DocumentFragment;
    const toast = fragment.firstElementChild as HTMLElement | null;
    if (!toast) return;
    toast.dataset.tone = tone;
    if (detail.topic) toast.dataset.topic = detail.topic;
    if (message.length > STACKED_FROM) toast.dataset.stacked = 'true';
    const messageEl = toast.querySelector<HTMLElement>('[data-alert-message]');
    if (messageEl) messageEl.textContent = message;
    toast.querySelector('[data-toast-close]')?.addEventListener('click', () => {
      remove(toast);
      read?.();
    });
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

    // "Undo": runs once, then confirms (or reports that it failed, with the server's reason if it gave one)
    const undoButton = toast.querySelector<HTMLButtonElement>('[data-toast-undo]');
    // The labels come from Toaster.astro in the user's language
    if (undoButton && undo && root.dataset.undoLabel) {
      undoButton.hidden = false;
      undoButton.textContent = root.dataset.undoLabel;
      if (settle) settlers.set(toast, settle);
      undoButton.addEventListener('click', async () => {
        undoButton.disabled = true;
        settlers.delete(toast);
        try {
          await undo();
          remove(toast);
          showToast(root.dataset.undoneLabel ?? '', 'info');
        } catch (err) {
          console.warn('[toast] Undo failed:', err);
          remove(toast);
          showFailure(err, root.dataset.undoFailedLabel ?? '');
        }
      });
    }

    const actionButton = toast.querySelector<HTMLButtonElement>('[data-toast-action]');
    if (actionButton && action) {
      actionButton.hidden = false;
      actionButton.textContent = action.label;
      actionButton.addEventListener('click', () => {
        remove(toast);
        read?.();
        action.run();
      });
    }

    if (durationMs > 0) {
      // Hovering or focusing pauses the timer so the text can be read.
      let timer = 0;
      let endsAt = 0;
      let left = durationMs;
      const run = (ms: number) => {
        paused.delete(toast);
        window.clearTimeout(timer);
        endsAt = Date.now() + ms;
        timer = window.setTimeout(() => remove(toast), ms);
      };
      const resume = () => run(Math.max(left, LEFT_MIN));
      const pause = () => {
        if (!paused.has(toast)) left = endsAt - Date.now();
        window.clearTimeout(timer);
        paused.set(toast, resume);
      };
      run(durationMs);
      toast.addEventListener('mouseenter', pause);
      toast.addEventListener('focusin', pause);
      toast.addEventListener('mouseleave', () => !toast.contains(document.activeElement) && run(1500));
      toast.addEventListener('focusout', resume);
    } else {
      // Said again, a message takes the place of the one still standing
      for (const child of [...list.children] as HTMLElement[]) {
        if (!child.dataset.lasting) continue;
        const standing = { message: child.querySelector('[data-alert-message]')?.textContent ?? '', tone: child.dataset.tone, topic: child.dataset.topic };
        if (saysTheSame(standing, { message, tone, topic: detail.topic })) child.remove();
      }
      toast.dataset.lasting = 'true';
    }

    list.append(toast);
    // Lasting toasts wait for their reader; only short-lived ones make room.
    const visible = [...list.children].filter((child) => !(child as HTMLElement).dataset.leaving && !(child as HTMLElement).dataset.lasting);
    for (const extra of visible.slice(0, Math.max(0, visible.length - MAX_VISIBLE))) remove(extra as HTMLElement);
    const buttons = [undoButton, actionButton, report].flatMap((button) => (button && !button.hidden && button.textContent ? [button.textContent] : []));
    void late.then((host) => {
      host?.changed();
      host?.say([message, ...buttons], tone === 'danger');
    });
  };

  window.addEventListener(TOAST_EVENT, (event) => render((event as CustomEvent<ToastDetail>).detail));
  window.addEventListener(DISMISS_EVENT, (event) => dismiss((event as CustomEvent<string>).detail));

  try {
    const queued = readQueue();
    sessionStorage.removeItem(QUEUE_KEY);
    queued.forEach(render);
  } catch {
    // No storage, nothing queued.
  }
}
