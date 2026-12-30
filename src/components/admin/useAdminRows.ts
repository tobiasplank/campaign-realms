/**
 * Rows of a list in the admin area (redesign, stage 11): the newest ones come
 * with the page, the search filters them at once. When there are more than the
 * page got, it asks the server, which looks through all of them. Actions on a
 * row change it in both lists.
 */
import { useEffect, useState } from 'react';
import { fetchWire } from '../../lib/api/client';
import { looseObject, type Parser } from '../../lib/api/wire';
import { ServerMessageError } from '../../lib/ui/serverMessage';
import { showFailure, showToast } from '../../lib/ui/toast';
import { postAdmin } from './adminFetch';

const TYPING_MS = 300;

/** A button that had the focus was switched off or replaced by its action: its row goes on with it */
function keepFocus(id: string): void {
  if (document.activeElement !== document.body) return;
  const buttons = [...document.querySelectorAll<HTMLButtonElement>(`[data-admin-row="${id}"] button`)];
  buttons.filter((button) => button.offsetParent).at(-1)?.focus({ preventScroll: true });
}

interface AdminRowsOptions<T extends { id: string }> {
  rows: T[];
  /** All there are; null when unknown */
  total: number | null;
  /** Route of the search; its answer holds `rows` under `key` */
  url: string;
  rowsParser: Parser<T[]>;
  answerKey: string;
  /** What a row is found by */
  words: (row: T) => readonly (string | null)[];
}

export function useAdminRows<T extends { id: string }>({ rows, total, url, rowsParser, answerKey, words }: AdminRowsOptions<T>) {
  const [loaded, setLoaded] = useState(rows);
  const [found, setFound] = useState<{ query: string; rows: T[] } | null>(null);
  const [query, setQuery] = useState('');
  /** What the server could not look for; the list says so until the next try */
  const [failed, setFailed] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const needle = query.trim().toLowerCase();
  const isPartial = total === null || total > rows.length;

  useEffect(() => {
    if (!needle || !isPartial || failed === needle) return;
    const request = new AbortController();
    const timer = window.setTimeout(() => {
      fetchWire(`${url}?q=${encodeURIComponent(needle)}`, { signal: request.signal }, looseObject({ [answerKey]: rowsParser }), (status, message) => new ServerMessageError(message ?? '', status))
        .then((answer) => setFound({ query: needle, rows: answer[answerKey] }))
        .catch((err: unknown) => {
          if (request.signal.aborted) return;
          console.error('[admin] Searching failed:', err instanceof Error ? err.name : 'unknown');
          setFailed(needle);
        });
    }, TYPING_MS);
    return () => {
      window.clearTimeout(timer);
      request.abort();
    };
  }, [needle, isPartial, url, rowsParser, answerKey, failed]);

  const local = needle ? loaded.filter((row) => words(row).some((word) => word?.toLowerCase().includes(needle))) : loaded;
  const more = needle && isPartial && found?.query === needle ? found.rows.filter((row) => !local.some((shown) => shown.id === row.id)) : [];

  const change = (id: string, values: Partial<T>) => {
    const changed = (list: T[]) => list.map((row) => (row.id === id ? { ...row, ...values } : row));
    setLoaded(changed);
    setFound((current) => current && { ...current, rows: changed(current.rows) });
  };

  /** Sends an action for one row; false when it failed, the reason is shown */
  const act = async (id: string, route: string, payload: Record<string, unknown>, fallback: string): Promise<boolean> => {
    setBusyId(id);
    try {
      const result = await postAdmin(route, payload);
      if (!result.ok) showFailure(new ServerMessageError(result.message ?? '', result.status), fallback);
      return result.ok;
    } catch (err) {
      console.error('[admin] An action failed:', err instanceof Error ? err.name : 'unknown');
      showToast(fallback, 'danger');
      return false;
    } finally {
      setBusyId(null);
      // The list shows the change first
      window.setTimeout(() => keepFocus(id), 100);
    }
  };

  return {
    visible: [...local, ...more],
    query,
    setQuery,
    change,
    act,
    busyId,
    /** Rows shown of all, for the hint below a list without a search */
    hidden: !needle && total !== null && total > loaded.length ? { shown: loaded.length, total } : null,
    searching: Boolean(needle) && isPartial && found?.query !== needle && failed !== needle,
    hasFailed: Boolean(needle) && failed === needle,
    retry: () => setFailed(null),
  };
}
