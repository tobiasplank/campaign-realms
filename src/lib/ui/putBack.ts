/** Rows of a form that come back with "Undo" (goods and papers of a shop, goals of a quest) */

/**
 * The list with a removed row at its old place again, whatever else changed
 * since; null when so many came meanwhile that it has no room.
 */
export function putBack<T>(list: readonly T[], row: T, at: number, max: number, idOf: (row: T) => string): T[] | null {
  if (list.some((entry) => idOf(entry) === idOf(row))) return [...list];
  return list.length >= max ? null : list.toSpliced(at, 0, row);
}

/** Where a removed row belongs when its neighbours may be gone as well; `order` names every row there ever was */
export const placeAmong = (list: readonly string[], id: string, order: readonly string[]): number => list.filter((other) => order.indexOf(other) < order.indexOf(id)).length;
