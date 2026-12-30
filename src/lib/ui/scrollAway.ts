/**
 * Bars that make room while someone reads on: away after scrolling down, back
 * after scrolling up (plan 20261229_plan_fight_field.md). Small movements of a
 * resting finger change nothing. The bar itself is components/base/BottomSearch.tsx.
 */
export interface ScrollAway {
  away: boolean;
  /** Where the last change of direction was counted from */
  from: number;
}

/** So far a finger has to move before the bar answers */
export const AWAY_AFTER_PX = 12;

export const atRest = (top: number): ScrollAway => ({ away: false, from: top });

export function afterScroll({ away, from }: ScrollAway, top: number): ScrollAway {
  // Moving on in the direction already answered carries the start along
  if (away ? top > from : top < from) return { away, from: top };
  if (Math.abs(top - from) < AWAY_AFTER_PX) return { away, from };
  return { away: top > from, from: top };
}

/** How far the keyboard reaches into a box: its bottom edge against what is still seen of the page */
export function coveredBelow(boxBottom: number, seen: { offsetTop: number; height: number }): number {
  return Math.max(0, Math.round(boxBottom - seen.offsetTop - seen.height));
}
