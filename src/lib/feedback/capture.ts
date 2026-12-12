/**
 * Browser side of bug reports (phase F): remembers the last errors of the
 * page (unhandled errors, rejected promises, console.error) and opens the
 * report and feedback dialogs (ReportDialogs.tsx) through window events.
 * Nothing leaves the browser until the user sends a report; what is sent
 * goes through sanitizeBugReport first and is shown to the user.
 */
// Named import: Vite bundles only this field of package.json
import { version as APP_VERSION } from '../../../package.json';
import { sanitizeBugReport, type BugReportInput } from './sanitize';

export const BUG_REPORT_EVENT = 'realm:report-bug';
export const FEEDBACK_EVENT = 'realm:feedback';
export const UNHANDLED_ERROR_EVENT = 'realm:unhandled-error';

export interface BugDetail {
  code: string;
  message: string;
  stack?: string;
}

interface RawError {
  message: string;
  stack: string;
}

const BUFFER = 10;
const recent: RawError[] = [];
let installed = false;

const describe = (value: unknown): RawError => {
  if (value instanceof Error) return { message: `${value.name}: ${value.message}`, stack: value.stack ?? '' };
  if (typeof value === 'string') return { message: value, stack: '' };
  try {
    return { message: JSON.stringify(value)?.slice(0, 500) ?? String(value), stack: '' };
  } catch {
    return { message: String(value), stack: '' };
  }
};

function remember(error: RawError) {
  recent.push({ message: error.message.slice(0, 2000), stack: error.stack.slice(0, 6000) });
  if (recent.length > BUFFER) recent.shift();
}

/** Benign browser noise that is no bug of the app */
const IGNORED = /ResizeObserver loop|Script error\.?$|AbortError|The user aborted/;

/** Starts remembering errors; unhandled ones are announced with UNHANDLED_ERROR_EVENT */
export function installErrorCapture(): void {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  const original = console.error.bind(console);
  console.error = (...args: unknown[]) => {
    const error = args.find((arg) => arg instanceof Error);
    const text = args.map((arg) => (arg instanceof Error ? `${arg.name}: ${arg.message}` : typeof arg === 'string' ? arg : describe(arg).message)).join(' ');
    remember({ message: text, stack: error instanceof Error ? (error.stack ?? '') : '' });
    original(...args);
  };
  const unhandled = (raw: RawError) => {
    if (IGNORED.test(raw.message)) return;
    remember(raw);
    window.dispatchEvent(new CustomEvent<BugDetail>(UNHANDLED_ERROR_EVENT, { detail: { code: 'unhandled', ...raw } }));
  };
  window.addEventListener('error', (event) => unhandled(describe(event.error ?? event.message)));
  window.addEventListener('unhandledrejection', (event) => unhandled(describe(event.reason)));
}

/** Opens the "Report bug" dialog, optionally for a specific error */
export function openBugReport(detail: BugDetail = { code: 'manual', message: '' }): void {
  window.dispatchEvent(new CustomEvent<BugDetail>(BUG_REPORT_EVENT, { detail }));
}

export function openFeedback(): void {
  window.dispatchEvent(new CustomEvent(FEEDBACK_EVENT));
}

/** The report as it will be sent: sanitized, with the last errors of the page */
export function buildBugReport(detail: BugDetail, comment: string, locale: string): BugReportInput | null {
  return sanitizeBugReport({
    code: detail.code,
    message: detail.message,
    stack: detail.stack ?? '',
    route: window.location.pathname,
    version: APP_VERSION,
    userAgent: navigator.userAgent,
    locale,
    comment,
    errors: recent.slice(-5).reverse(),
  });
}

export async function sendBugReport(report: BugReportInput): Promise<boolean> {
  const response = await fetch('/api/bug-reports', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(report) }).catch(() => null);
  return Boolean(response?.ok);
}
