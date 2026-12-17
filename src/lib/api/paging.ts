/**
 * Reading long lists from PostgREST on the server: it answers at most
 * `max_rows` rows per request (supabase/config.toml), and id lists in `.in()`
 * travel in the URL, which proxies cap at a few KiB. Fix of the content
 * library that lost its key grants once a campaign held a few hundred rows
 * (plan documentation/20261215_plan_session_one_feedback.md, S1b).
 */
import { logApiError } from './errors';

export const PAGE_ROWS = 1000;
/** About 1.9 KiB of uuids per request */
export const IDS_PER_REQUEST = 50;

type Page<T> = PromiseLike<{ data: T[] | null; error: { code?: string | null; message: string } | null }>;

/** Every row of a query, page by page; null when a page fails (logged under `area`) */
export async function allPages<T>(area: string, page: (from: number, to: number) => Page<T>): Promise<T[] | null> {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE_ROWS) {
    const { data, error } = await page(from, from + PAGE_ROWS - 1);
    if (error) {
      logApiError(area, 'Load failed', error);
      return null;
    }
    rows.push(...(data ?? []));
    if ((data?.length ?? 0) < PAGE_ROWS) return rows;
  }
}

/** An id list cut into parts small enough for one request's URL */
export function idChunks(ids: readonly string[], size = IDS_PER_REQUEST): string[][] {
  const chunks: string[][] = [];
  for (let start = 0; start < ids.length; start += size) chunks.push(ids.slice(start, start + size));
  return chunks;
}
