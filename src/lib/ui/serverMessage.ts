/**
 * Error that carries a message the server already localized (audit fix plan WP-10, F-A6-7).
 * Browser code shows `err.message` only for this class; native errors of fetch and
 * JSON parsing ("Failed to fetch", "Unexpected token") fall back to a dictionary text.
 */
import { isObject } from '../validate';

export class ServerMessageError extends Error {
  constructor(
    message: string,
    /** Of the answer, for `errorTone` */
    readonly status?: number,
  ) {
    super(message);
    this.name = 'ServerMessageError';
  }
}

/** The server's text when `body.error` is one, otherwise the dictionary `fallback` */
export function serverMessageOf(body: unknown, fallback: string): string {
  const error = isObject(body) ? body.error : undefined;
  return typeof error === 'string' && error ? error : fallback;
}

/** Text to show for a caught error: the server's message or the dictionary `fallback` */
export const shownMessage = (err: unknown, fallback: string): string =>
  err instanceof ServerMessageError && err.message ? err.message : fallback;

/** No right, somebody was faster, storage full, too many requests: the text says what to do, nothing is broken */
const EXPECTED: readonly number[] = [403, 409, 413, 429];
export const statusTone = (status: number): 'warning' | 'danger' => (EXPECTED.includes(status) ? 'warning' : 'danger');

/**
 * How to show the server's text for a caught error: only a failure nobody
 * expects is red and offers "Report bug" (Toaster.astro). For places that show
 * that text; a text of their own about a known refusal is a plain 'warning'.
 */
export const errorTone = (err: unknown): 'warning' | 'danger' =>
  err instanceof Error && err.message && 'status' in err && typeof err.status === 'number' ? statusTone(err.status) : 'danger';
