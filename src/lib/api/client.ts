/**
 * Shared JSON request of the browser clients (audit fix plan WP-21, F-A5-11,
 * [CODE-2], [CODE-6]): one place that sends JSON, reads the answer, raises
 * the area's error with the server's localized text and parses the body with
 * the caller's wire parser, so no client trusts a response with `as`.
 */
import { isPassing, markMadeUpFor, readBegins, readFailed } from './loadAgain';
import { apiFetch } from './request';
import { serverMessageOf } from '../ui/serverMessage';
import { type Parser, WireError } from './wire';
import { isObject } from '../validate';

export interface WireOptions {
  /** Treat answers without `success: true` as failures (routes that answer `{ success, ... }`) */
  requireSuccess?: boolean;
}

/**
 * Raises the area's error class; `message` is the server's text, or undefined
 * when it sent none; `body` is the unparsed answer for routes that add a code.
 */
export type ErrorFactory = (status: number, message: string | undefined, body: unknown) => Error;

const errorText = (body: unknown): string | undefined => {
  const text = serverMessageOf(body, '');
  return text || undefined;
};

/** Fetches `url` as JSON and returns the body parsed by `parser` */
export async function fetchWire<T>(url: string, init: RequestInit | undefined, parser: Parser<T>, toError: ErrorFactory, options: WireOptions = {}): Promise<T> {
  const isRead = (init?.method ?? 'GET').toUpperCase() === 'GET';
  const over = isRead ? readBegins() : undefined;
  try {
    return await request(url, init, isRead, parser, toError, options);
  } finally {
    over?.();
  }
}

async function request<T>(url: string, init: RequestInit | undefined, isRead: boolean, parser: Parser<T>, toError: ErrorFactory, options: WireOptions): Promise<T> {
  /** Nobody else would ask again: the page makes up for it by itself */
  let again = false;
  const began = Date.now();
  const failed = () => {
    if (isRead && !init?.signal?.aborted) again = readFailed(began);
  };
  const raised = (err: unknown) => {
    if (again) markMadeUpFor(err);
    return err;
  };
  const response = await apiFetch(url, {
    ...init,
    // Multipart uploads set their own content type
    headers: { ...(typeof init?.body === 'string' ? { 'Content-Type': 'application/json' } : {}), Accept: 'application/json', ...init?.headers },
  }).catch((err: unknown) => {
    failed();
    throw raised(err);
  });
  const body: unknown = await response.json().catch(() => {
    // The connection broke in the middle of the answer
    if (response.ok) failed();
    return {};
  });
  if (isPassing(response.status)) failed();
  const succeeded = !options.requireSuccess || (typeof body === 'object' && body !== null && 'success' in body && body.success === true);
  if (!response.ok || !succeeded) throw raised(toError(response.status, errorText(body), body));
  try {
    return parser(body);
  } catch (err) {
    if (err instanceof WireError) {
      console.error('[api] Unexpected response shape:', err.path);
      throw raised(toError(response.status, undefined, undefined));
    }
    throw err;
  }
}

/**
 * Typed reads of an answer whose shape depends on the outcome (auth and
 * settings forms in page scripts): each field is read with its type, so no
 * script works on the `any` that `response.json()` returns.
 */
export class Answer {
  constructor(readonly body: unknown) {}

  /** The field when it is a non-empty string */
  text(key: string): string | undefined {
    const value = isObject(this.body) ? this.body[key] : undefined;
    return typeof value === 'string' && value ? value : undefined;
  }

  /** The field when it is a list of strings */
  texts(key: string): string[] | undefined {
    const value = isObject(this.body) ? this.body[key] : undefined;
    return Array.isArray(value) && value.every((item) => typeof item === 'string') ? value : undefined;
  }

  /** True only when the field is `true` */
  flag(key: string): boolean {
    return isObject(this.body) && this.body[key] === true;
  }
}

/** The answer's JSON body for typed reads; an empty answer when it is not JSON */
export async function readAnswer(response: Response): Promise<Answer> {
  return new Answer(await response.json().catch(() => null));
}
