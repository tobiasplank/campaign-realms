/**
 * Shared error answers of the API routes (audit fix plan WP-10, [CODE-6] and [CODE-7]):
 * every failure is `{ success: false, error }` with a text in the request's language,
 * database errors are mapped by their code (never passed through), and logs carry only
 * the area, what failed and the error code, because database and auth messages can
 * contain names, email addresses and titles.
 */
import { type Locale, translate } from '../../i18n';
import { json } from '../http';
import { limitErrorResponse } from '../storage/media';

/** The parts of a PostgREST / Postgres / auth error the mapping looks at */
export interface DbError {
  code?: string | null;
  message?: string | null;
  details?: string | null;
}

type Params = Record<string, string | number>;

/** `{ success: false, error }` with the dictionary text `key` */
export const apiError = (locale: Locale, key: string, status: number, params?: Params): Response =>
  json({ success: false, error: translate(locale, key, params) }, status);

/** A code that identifies an error without any of its text */
export function errorCode(error: unknown): string {
  if (error && typeof error === 'object') {
    const { code, status, name } = error as { code?: unknown; status?: unknown; name?: unknown };
    if (typeof code === 'string' && code) return code;
    if (typeof status === 'number') return `status ${status}`;
    if (typeof name === 'string' && name) return name;
  }
  return 'unknown';
}

/** Logs that `what` failed in `area` with the error code only */
export function logApiError(area: string, what: string, error: unknown): void {
  console.error(`[${area}] ${what}:`, errorCode(error));
}

/** Postgres codes of requests the database refused as invalid */
const INVALID_CODES = new Set(['23502', '23503', '23514', '22001', '22003', '22023', '22P02']);

/**
 * Maps a database error to a response: quota and rate limits first (413 / 429),
 * then missing rights (403), conflicts (409) and invalid values (400); anything
 * else is logged by code and answered with `fallbackKey` (500).
 */
export function dbErrorResponse(error: DbError, locale: Locale, area: string, fallbackKey = 'api.serverError'): Response {
  const limit = limitErrorResponse(error, locale);
  if (limit) return limit;
  const code = error.code ?? '';
  if (code === '42501') {
    // Read as a plain refusal, but it may also be a grant the database lacks
    logApiError(area, 'Refused by the database', error);
    return apiError(locale, 'api.forbidden', 403);
  }
  if (code === '23505' || code === '40001') return apiError(locale, 'api.conflict', 409);
  if (INVALID_CODES.has(code)) return apiError(locale, 'api.invalidRequest', 400);
  logApiError(area, 'Database error', error);
  return apiError(locale, fallbackKey, 500);
}

/** Logs an unexpected exception by code and answers with `fallbackKey` (500) */
export function exceptionResponse(error: unknown, locale: Locale, area: string, fallbackKey = 'api.serverError'): Response {
  logApiError(area, 'Unexpected error', error);
  return apiError(locale, fallbackKey, 500);
}

/**
 * Runs a database write once more when it and another one waited for each other
 * (40P01). The database took all of it back, so nothing is done twice. Only
 * for writes nobody else can repeat for the caller, as deleting a campaign.
 */
export async function againAfterDeadlock<T extends { error: DbError | null }>(work: () => PromiseLike<T>): Promise<T> {
  const first = await work();
  return first.error?.code === '40P01' ? work() : first;
}
