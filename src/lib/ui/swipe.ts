/**
 * Swiping sideways between the tabs of a page on phones (character sheet).
 * How far a finger has to go is decided here, without the browser: a quick
 * swipe moves on by one tab, holding on and pulling further skips several.
 */

/** Sideways way in px before a swipe means anything; back below it nothing happens */
export const SWIPE_START = 40;
/** From here on a second tab, at least; ordinary swipes end before */
const SECOND_FROM = 150;
const SECOND_SHARE = 0.38;
/** Way for every further tab */
const EACH_NEXT = 38;
/** A swipe shorter than this is a flick, which never skips a tab however long it is */
export const FLICK_MS = 260;
/** Strip at both edges of the screen that belongs to the system's own back gesture */
const EDGE = 28;

/** How many tabs a way of `dx` px moves on; swiping left (negative) goes on to the next ones */
export function swipeSteps(dx: number, width: number, elapsed: number): number {
  const way = Math.abs(dx);
  if (way < SWIPE_START) return 0;
  const second = Math.min(SECOND_FROM, width * SECOND_SHARE);
  const steps = elapsed < FLICK_MS || way < second ? 1 : 2 + Math.floor((way - second) / EACH_NEXT);
  return dx < 0 ? steps : -steps;
}

/** The tab a swipe leads to, at most the first or last one; null when it leads nowhere or went further up or down than sideways */
export function swipeTarget<T>(tabs: readonly T[], active: T, dx: number, dy: number, width: number, elapsed: number): T | null {
  const from = tabs.indexOf(active);
  if (from < 0 || Math.abs(dy) > Math.abs(dx)) return null;
  const to = Math.min(Math.max(from + swipeSteps(dx, width, elapsed), 0), tabs.length - 1);
  return to === from ? null : tabs[to];
}

/** What a finger does after its first px: 'none' as long as nobody can tell */
export function swipeDirection(dx: number, dy: number): 'sideways' | 'other' | 'none' {
  if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return 'none';
  return Math.abs(dx) > Math.abs(dy) * 1.5 ? 'sideways' : 'other';
}

export const startsAtEdge = (x: number, width: number): boolean => x < EDGE || x > width - EDGE;

const OWN_GESTURE = 'input, textarea, select, [role="combobox"], dialog, [popover], [contenteditable]:not([contenteditable="false"]), [role="slider"], [role="dialog"]';

/** Whether something between the touched element and `area` uses sideways movement itself: fields, sliders, dialogs, what scrolls sideways or is dragged */
export function hasOwnGesture(touched: Element, area: Element): boolean {
  if (touched.closest(OWN_GESTURE)) return true;
  for (let element: Element | null = touched; element && element !== area; element = element.parentElement) {
    const style = getComputedStyle(element);
    if (style.touchAction === 'none') return true;
    if (element.scrollWidth > element.clientWidth + 1 && /auto|scroll/.test(style.overflowX)) return true;
  }
  return false;
}
