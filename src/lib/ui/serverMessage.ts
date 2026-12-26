/**
 * Error that carries a message the server already localized (audit fix plan WP-10, F-A6-7).
 * Browser code shows `err.message` only for this class; native errors of fetch and
 * JSON parsing ("Failed to fetch", "Unexpected token") fall back to a dictionary text.
 */
import { isObject } from '../validate';

export class ServerMessageError extends Error {
  constructor(
    message: string,
    /** Of the answer, for `failureOf` */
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
 * What a view says about a caught error, text and tone together: the server's
 * text, a warning when it is a refusal the member can act on, otherwise the
 * dictionary `fallback`, always red with "Report bug" (Toaster.astro). `shown`
 * says whether the error's own text is meant for members; views that know
 * another class with a text of the server pass it.
 */
export function failureOf(err: unknown, fallback: string, shown = err instanceof ServerMessageError): { text: string; tone: 'warning' | 'danger' } {
  if (!shown || !(err instanceof Error) || !err.message) return { text: fallback, tone: 'danger' };
  return { text: err.message, tone: 'status' in err && typeof err.status === 'number' ? statusTone(err.status) : 'danger' };
}
