/**
 * The free dice tray: clicking a die adds it to a formula, and the formula
 * stays editable as text. The text is the single source; the counts on the
 * die buttons are read from it, so editing the text updates them too.
 * German notation (W for d) is read and written with the reader's symbol.
 */
import { DIE_SIZES, type DieSize } from './dice';

const TERM = /([+-]?)\s*(\d*)\s*[dw](\d+)/gi;

/** Dice per size in the formula, positive terms only (`2d6+1d6` counts 3) */
export function trayCounts(formula: string): Partial<Record<DieSize, number>> {
  const counts: Partial<Record<DieSize, number>> = {};
  for (const [, sign, count, sides] of formula.matchAll(TERM)) {
    const size = Number(sides) as DieSize;
    if (sign === '-' || !DIE_SIZES.includes(size)) continue;
    counts[size] = (counts[size] ?? 0) + (count === '' ? 1 : Number(count));
  }
  return counts;
}

/** The formula with one more die of `sides`: raises its first term or appends one */
export function addTrayDie(formula: string, sides: DieSize, symbol: string): string {
  const trimmed = formula.trim();
  let raised = false;
  const next = trimmed.replace(TERM, (match, sign: string, count: string, size: string) => {
    if (raised || sign === '-' || Number(size) !== sides) return match;
    raised = true;
    return `${sign}${(count === '' ? 1 : Number(count)) + 1}${symbol}${size}`;
  });
  if (raised) return next;
  return trimmed === '' ? `1${symbol}${sides}` : `${trimmed}+1${symbol}${sides}`;
}
