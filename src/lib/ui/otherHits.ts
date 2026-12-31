/**
 * Hits of a search that the chosen filter leaves out (redesign, drawings
 * stil-m-1 to -3). It counts with the lists the page itself would show under
 * the other filters, so nobody learns of anything they could not open there.
 */
export interface HitFilter<T> {
  value: T;
  label: string;
}

export interface OtherHits<T> extends HitFilter<T> {
  count: number;
  /** The chosen filter shows hits too: these come on top */
  more: boolean;
}

/**
 * The filter that leads to the hits left out, or null when there are none.
 * The first filter shows everything. A narrower one is named only when
 * nothing is shown now and it holds every hit: whoever goes there misses none.
 */
export function otherHits<T>(query: string, filters: readonly HitFilter<T>[], chosen: T, listOf: (filter: T) => readonly unknown[]): OtherHits<T> | null {
  const [all, ...narrower] = filters;
  if (!query.trim() || !all || all.value === chosen) return null;
  const here = listOf(chosen).length;
  const total = listOf(all.value).length;
  if (total <= here) return null;
  if (here > 0) return { ...all, count: total - here, more: true };
  const only = narrower.find((filter) => filter.value !== chosen && listOf(filter.value).length === total);
  return { ...(only ?? all), count: total, more: false };
}

/** The same where several questions narrow the list at once: only dropping them all leads to the rest. `total` counts without any */
export const unfilteredHits = (query: string, here: number, total: number) => (query.trim() && total > here ? { label: '', count: total - here, more: here > 0 } : null);
