/**
 * How high a stack of coins is drawn (documentation/20261221_plan_next_stage/
 * 06_text_items.md, redesign step 19): a few discs stand for the amount, and
 * a change to it always shows on at least one of them.
 */

const DISCS_MAX = 14;
/** Beside a stack that changes the others stay low */
const DISCS_BESIDE = 6;

export interface StackDiscs {
  /** Discs drawn, those that go included */
  discs: number;
  /** The first disc, counted from the bottom, that comes or goes; equal to `discs` when nothing changes */
  from: number;
}

const height = (count: number): number => (count > 0 ? Math.min(DISCS_MAX, Math.round(1 + 0.9 * Math.sqrt(count))) : 0);

/**
 * The discs for `count` coins that were `start` before. `start` is null when
 * nobody knows what was there: then the discs stand for the change alone.
 */
export function stackDiscs(count: number, start: number | null, beside = false): StackDiscs {
  if (start === null) return { discs: height(Math.abs(count)), from: 0 };
  if (count === start) {
    const discs = beside ? Math.min(DISCS_BESIDE, height(count)) : height(count);
    return { discs, from: discs };
  }
  const discs = height(Math.max(count, start));
  // A change too small for a disc of its own marks the one on top
  return { discs, from: Math.min(height(Math.min(count, start)), Math.max(0, discs - 1)) };
}
