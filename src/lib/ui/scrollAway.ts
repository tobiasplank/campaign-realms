/**
 * Bars that make room while someone reads on: away after scrolling down, back
 * after scrolling up (plan 20261229_plan_fight_field.md). Small movements of a
 * resting finger change nothing. The bars themselves are components/base/BottomSearch.tsx
 * and components/base/ModuleNew.tsx.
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

/** `stays`: the bar shows here all the same, so what comes next is counted from here, and leaving that place takes as long a way as anywhere */
export function afterScrollNear(before: ScrollAway, top: number, stays: () => boolean): ScrollAway {
  const next = afterScroll(before, top);
  return next.away && stays() ? atRest(top) : next;
}

/** At the start of what scrolls, or so near its end that a bar of this height hides nothing any more */
export function atPageEdge({ scrollTop, scrollHeight, clientHeight }: Pick<Element, 'scrollTop' | 'scrollHeight' | 'clientHeight'>, barHeight: number): boolean {
  return scrollTop < AWAY_AFTER_PX || scrollHeight - clientHeight - scrollTop <= Math.max(barHeight, AWAY_AFTER_PX);
}

/** How far the keyboard reaches into a box: its bottom edge against what is still seen of the page */
export function coveredBelow(boxBottom: number, seen: { offsetTop: number; height: number }): number {
  return Math.max(0, Math.round(boxBottom - seen.offsetTop - seen.height));
}
