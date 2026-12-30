/**
 * Bug reports without personal data or secrets (phase F). Runs in the
 * browser before sending (the user sees exactly what goes out) and again on
 * the server before storing, so a modified client can't skip it.
 *
 * Removed: UUIDs and public ids, e-mail addresses, query strings and
 * fragments, JWTs, base64 and hex blocks, long numbers, IP addresses and
 * anything quoted (error messages often quote user content such as names).
 * Routes keep only fixed path words; every other segment becomes `:id`.
 */
import { isObject } from '../validate';

export const REPORT_LIMITS = {
  message: 500,
  stack: 3000,
  frames: 15,
  route: 200,
  comment: 2000,
  feedback: 4000,
  contact: 200,
  code: 80,
  userAgent: 120,
  errors: 5,
  version: 40,
} as const;

const RULES: [RegExp, string][] = [
  // JWTs and bearer tokens
  [/\beyJ[\w-]+\.[\w-]+\.[\w-]+/g, '<token>'],
  [/\b(bearer|token|key|secret|password|apikey|api_key|authorization)\s*[:=]\s*\S+/gi, '$1=<secret>'],
  [/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '<email>'],
  [/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, '<id>'],
  // Query strings and fragments of URLs
  [/([?#])[^\s'"()<>:]*/g, '$1<params>'],
  [/\b\d{1,3}(\.\d{1,3}){3}\b/g, '<ip>'],
  // Base64 / base64url and hex blocks (keys, ciphertext)
  [/(?=[A-Za-z0-9+/]*[+])[A-Za-z0-9+/]{40,}={0,2}|[A-Za-z0-9+/]{40,}={1,2}/g, '<data>'],
  [/(?=[A-Za-z0-9+_-]*\d)(?=[A-Za-z0-9+_-]*[A-Za-z])[A-Za-z0-9+_-]{32,}={0,2}/g, '<data>'],
  [/\b[0-9a-f]{16,}\b/gi, '<hex>'],
  [/\d{6,}/g, '<number>'],
];

/**
 * Quoted text in a message is often user content (names, titles). Each quote
 * pairs only with its own closing mark; an apostrophe between letters is part
 * of a word, not a quote.
 */
const QUOTE_PAIRS: [string, string][] = [
  ['"', '"'],
  ['`', '`'],
  ['“', '”'],
  ['„', '“'],
  ['„', '”'],
  ['«', '»'],
  ['»', '«'],
];
const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const PAIRED = QUOTE_PAIRS.map(
  ([open, close]) => new RegExp(`${escapeRegExp(open)}[^${escapeRegExp(close)}\\n]{1,500}${escapeRegExp(close)}`, 'g'),
);
/** Single quotes: the opening one not after a letter, the closing one not before one (apostrophes inside) */
const SINGLE_QUOTED = [
  /(?<![\p{L}\p{N}])'(?:[^'\n]|'(?=[\p{L}\p{N}])){1,500}'(?![\p{L}\p{N}])/gu,
  /‘(?:[^’\n]|’(?=[\p{L}\p{N}])){1,500}’(?![\p{L}\p{N}])/gu,
];
/** A quote left without its partner hides the rest of the line */
const UNPAIRED = /(?:["`“„‘«»]|(?<![\p{L}\p{N}])'|'(?![\p{L}\p{N}]))[^\n]*/gu;

/** Replaces quoted passages with `<text>`, unpaired quotes up to the end of the line */
export function scrubQuotes(value: string): string {
  const kept: string[] = [];
  const hold = (quoted: string): string => {
    kept.push(`${quoted[0]}<text>${quoted[quoted.length - 1]}`);
    return `\u0001${kept.length - 1}\u0002`;
  };
  let text = value;
  for (const pattern of PAIRED) text = text.replace(pattern, hold);
  for (const pattern of SINGLE_QUOTED) text = text.replace(pattern, hold);
  text = text.replace(UNPAIRED, '<text>');
  // eslint-disable-next-line no-control-regex -- strips control characters on purpose
  return text.replace(/\u0001(\d+)\u0002/g, (_, index: string) => kept[Number(index)] ?? '');
}

/** Public campaign ids and other codes: mixed letters and digits, 8 or more */
const CODE_SEGMENT = /^(?=.*\d)(?=.*[a-z])[a-z0-9_-]{6,}$/i;

export function scrubText(value: string, max: number, quotes = true): string {
  // eslint-disable-next-line no-control-regex -- strips control characters on purpose
  let text = value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
  if (quotes) text = scrubQuotes(text);
  for (const [pattern, replacement] of RULES) text = text.replace(pattern, replacement);
  // Path segments that look like ids inside URLs or paths
  text = text.replace(/\/([A-Za-z0-9_-]{6,})(?=[/\s:)?#]|$)/g, (match, segment: string) => (CODE_SEGMENT.test(segment) ? '/:id' : match));
  // The segment after these is always an id, even a public id without digits
  text = text.replace(/\/(campaigns|characters|join|npcs)\/(?!:id\b)[^/\s:)?#]+/g, '/$1/:id');
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

/**
 * The fixed words of page routes (`src/pages`); every other segment is an id
 * or a name. A test checks that this list covers the pages.
 */
export const ROUTE_WORDS: ReadonlySet<string> = new Set([
  '404', 'address-changed', 'admin', 'app', 'appearance', 'assistant', 'campaigns', 'catalog', 'characters', 'check-email', 'checkpoints', 'code', 'codes',
  'codex', 'colors', 'conform', 'content', 'dashboard', 'dev', 'distribute', 'documents', 'edit', 'encounters', 'fight', 'forgot', 'history', 'imprint',
  'join', 'journal', 'level-up', 'login', 'logs', 'maintenance', 'maps', 'mfa', 'new', 'npcs', 'onboarding', 'password', 'pictures', 'planning', 'players',
  'premade', 'privacy', 'profile', 'quests', 'register', 'reset', 'review', 'secure', 'settings', 'sheet', 'shops', 'sign-in', 'statblock', 'storage',
  'styleguide', 'table', 'unavailable', 'unlock', 'vault', 'versions', 'welcome', 'world',
]);

/** A route without ids: `/campaigns/y73hj5bsbn/shops` -> `/campaigns/:id/shops` */
export function scrubRoute(path: string): string {
  const pathname = path.split(/[?#]/)[0] ?? '';
  const segments = pathname
    .split('/')
    .filter(Boolean)
    .map((segment) => (ROUTE_WORDS.has(segment) ? segment : ':id'));
  const route = `/${segments.join('/')}`;
  return route.slice(0, REPORT_LIMITS.route);
}

/** Keeps stack frames (function and file position), drops everything else */
export function scrubStack(stack: string): string {
  const frames = stack
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => /^at\s|@/.test(line))
    .slice(0, REPORT_LIMITS.frames)
    .map((line) =>
      scrubText(
        // Only the path of a file URL, no host
        line.replace(/\bhttps?:\/\/[^/\s)]+/g, ''),
        300,
      ),
    );
  return frames.join('\n').slice(0, REPORT_LIMITS.stack);
}

/** Browser family and major version only */
export function scrubUserAgent(userAgent: string): string {
  const match = /(Firefox|Edg|OPR|Chrome|Safari)\/(\d+)/.exec(userAgent);
  const platform = /Android|iPhone|iPad|Windows|Mac OS X|Linux/.exec(userAgent)?.[0] ?? 'Other';
  return `${match ? `${match[1] === 'Edg' ? 'Edge' : match[1]} ${match[2]}` : 'Other'} (${platform})`.slice(0, REPORT_LIMITS.userAgent);
}

export interface CapturedError {
  message: string;
  stack: string;
}

/** What a bug report holds, as stored */
export interface BugReportInput {
  code: string;
  message: string;
  stack: string;
  route: string;
  version: string;
  userAgent: string;
  locale: string;
  comment: string;
  /** Errors logged shortly before (sanitized) */
  errors: CapturedError[];
}

const str = (value: unknown): string => (typeof value === 'string' ? value : '');

/** Sanitizes a report from anywhere (browser input or request body); null when it isn't one */
export function sanitizeBugReport(value: unknown): BugReportInput | null {
  if (!isObject(value)) return null;
  const errors = Array.isArray(value.errors) ? value.errors.filter(isObject).slice(0, REPORT_LIMITS.errors) : [];
  const report: BugReportInput = {
    code: scrubText(str(value.code), REPORT_LIMITS.code),
    message: scrubText(str(value.message), REPORT_LIMITS.message),
    stack: scrubStack(str(value.stack)),
    route: scrubRoute(str(value.route)),
    version: scrubText(str(value.version), REPORT_LIMITS.version, false),
    userAgent: scrubUserAgent(str(value.userAgent)),
    locale: /^[a-z]{2}(-[A-Z]{2})?$/.test(str(value.locale)) ? str(value.locale) : 'en',
    comment: scrubText(str(value.comment), REPORT_LIMITS.comment, false),
    errors: errors.map((entry) => ({ message: scrubText(str(entry.message), REPORT_LIMITS.message), stack: scrubStack(str(entry.stack)) })),
  };
  if (!report.message && !report.comment && report.errors.length === 0) return null;
  return report;
}

export const FEEDBACK_KINDS = ['idea', 'problem', 'praise'] as const;
export type FeedbackKind = (typeof FEEDBACK_KINDS)[number];

export interface FeedbackInput {
  kind: FeedbackKind;
  message: string;
  /** Null when anonymous */
  contact: string | null;
  anonymous: boolean;
}

export function parseFeedback(value: unknown): FeedbackInput | null {
  if (!isObject(value) || typeof value.anonymous !== 'boolean' || !(FEEDBACK_KINDS as readonly unknown[]).includes(value.kind)) return null;
  const message = str(value.message).trim();
  if (!message || message.length > REPORT_LIMITS.feedback) return null;
  const contact = value.anonymous ? null : str(value.contact).trim().slice(0, REPORT_LIMITS.contact) || null;
  return { kind: value.kind as FeedbackKind, message, contact, anonymous: value.anonymous };
}
