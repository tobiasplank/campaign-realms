/**
 * What the keyboard does in a list of choices (selectList.ts), as browsers do
 * it in their own: arrows, pages, first and last, and first letters.
 */
import { searchable } from './searchable';

/** Entries a page key passes */
const PAGE = 10;

/** The entry a key leads to, null for keys that don't move */
export function stepTo(key: string, index: number, count: number): number | null {
  const steps: Record<string, number> = { ArrowDown: index + 1, ArrowUp: index - 1, PageDown: index + PAGE, PageUp: index - PAGE, Home: 0, End: count - 1 };
  return Object.hasOwn(steps, key) ? Math.max(0, Math.min(count - 1, steps[key])) : null;
}

/**
 * The next entry that begins with what was typed, -1 when none does. The same
 * letter again goes on to the next one; more letters may stay where they are.
 */
export function typedEntry(labels: readonly string[], index: number, typed: string): number {
  const wanted = searchable(typed);
  const same = [...wanted].every((letter) => letter === wanted[0]);
  const beginning = same ? wanted[0] : wanted;
  for (let step = same ? 1 : 0; step <= labels.length; step++) {
    const at = (index + step) % labels.length;
    if (searchable(labels[at]).startsWith(beginning)) return at;
  }
  return -1;
}
