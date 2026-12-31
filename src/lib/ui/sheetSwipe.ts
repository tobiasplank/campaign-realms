/**
 * Sheets that come from the bottom on phones close by a swipe down (wish of
 * 2026-12-31): dialogs, drawers, lists of select fields. Only a sheet whose
 * grip (`.realm-sheet-grip`) shows can be drawn, so the styles decide where.
 * A calm tap chooses, a swipe closes, and neither does the other's work: what
 * moved is no tap, a list that is scrolled down scrolls first, a short pull
 * springs back, and what was entered is never lost without a question
 * (sheetInput.ts). Where something is typed only the head of the sheet draws
 * it: in the middle of a form a pull means to scroll.
 */
import { reducedMotion } from './motion';
import type { SheetGuard } from './sheetInput';

/** Less than this way in px is a tap */
const CALM = 10;
/** Drawn this far a sheet closes when let go: a share of its height, at most so many px */
const FAR = 140;
const FAR_SHARE = 0.3;
/** A flick (px per ms) closes after a shorter way */
const FLICK = 0.55;
const FLICK_FROM = 36;
/** The speed counts what the finger did in this time (ms) before it let go */
const TRACE = 100;
const RESTED = 80;
const LEAVES_IN = 220;
/** A page may answer the closing with a question and keep the sheet */
const ASKED_AFTER = 60;
/** The tap that ends a movement comes within this time */
const TAP_AFTER = 350;

/** What takes the movement for itself */
const OWN_MOVEMENT = 'textarea, input:not([type="checkbox"], [type="radio"], [type="button"]), [contenteditable="true"], [role="slider"], canvas';

/** Whether a sheet let go after `way` px at `speed` px/ms (down is positive) closes */
export const swipeCloses = (way: number, speed: number, height: number): boolean =>
  speed > -0.15 && (way > Math.min(FAR, height * FAR_SHARE) || (speed > FLICK && way > FLICK_FROM));

/** How fast the finger last moved; a finger that rested before letting go has no speed */
export function endSpeed(trace: readonly { at: number; y: number }[], end: number): number {
  const last = trace.at(-1);
  if (!last || end - last.at > RESTED) return 0;
  return (last.y - trace[0].y) / Math.max(1, last.at - trace[0].at);
}

const layerOf = (element: Element): Element | null => element.closest('dialog, [popover]');

/** Whether pulling down at `touched` may draw the sheet: always at its head, elsewhere only where nothing above can be scrolled to */
function draws(touched: Element, sheet: HTMLElement): boolean {
  if (touched === sheet || touched.closest(OWN_MOVEMENT)) return false;
  if (touched.closest('[data-sheet-head]')) return true;
  for (let element: Element | null = touched; element; element = element.parentElement) {
    const { overflowY, touchAction } = getComputedStyle(element);
    if (touchAction === 'none') return false;
    if (element.scrollTop > 0 && /auto|scroll/.test(overflowY)) return false;
    if (element === sheet) return true;
  }
  return false;
}

/**
 * `guard` is null for the moment until it is loaded, in which nobody has typed
 * yet. `close` may leave the sheet open (a question comes first): then it comes back. Returns how to stop.
 */
export function sheetSwipe(sheet: HTMLElement, close: () => void, guard: () => SheetGuard | null = () => null): () => void {
  let pull: { x: number; y: number; may: boolean; holds: boolean; from: number | null; trace: { at: number; y: number }[] } | null = null;
  let moved = false;
  let noTapBefore = 0;
  let leaving = false;

  const stand = (way: number, smooth: boolean) => {
    const moves = smooth && !reducedMotion();
    sheet.style.transition = moves ? `translate ${LEAVES_IN}ms cubic-bezier(0.2, 0.8, 0.3, 1)` : 'none';
    sheet.style.translate = `0 ${way}px`;
    sheet.style.setProperty('--realm-sheet-shown', String(Math.max(0, 1 - way / Math.max(1, sheet.offsetHeight))));
  };
  const reset = () => {
    for (const property of ['transition', 'translate', '--realm-sheet-shown']) sheet.style.removeProperty(property);
  };
  const back = () => {
    stand(0, true);
    window.setTimeout(() => {
      if (!pull && !leaving) reset();
    }, LEAVES_IN);
  };
  const leave = () => {
    leaving = true;
    stand(sheet.offsetHeight + 20, true);
    window.setTimeout(
      () => {
        close();
        window.setTimeout(() => {
          leaving = false;
          if (sheet.getClientRects().length > 0) back();
          else reset();
        }, ASKED_AFTER);
      },
      reducedMotion() ? 0 : LEAVES_IN,
    );
  };

  const onStart = (event: TouchEvent) => {
    if (leaving) return;
    const [touch] = event.touches;
    if (event.touches.length > 1) {
      if (pull?.from != null) back();
      pull = null;
      moved = true;
      return;
    }
    moved = false;
    const grip = sheet.querySelector('.realm-sheet-grip');
    if (!(event.target instanceof Element) || !grip?.getClientRects().length || layerOf(event.target) !== layerOf(sheet)) return;
    const drawn = draws(event.target, sheet);
    // Nothing above to scroll to, but no way out either: the sheet holds still, and the browser doesn't load the page again
    const holds = drawn && !event.target.closest('[data-sheet-head]') && guard()?.isForm() === true;
    pull = { x: touch.clientX, y: touch.clientY, may: drawn && !holds, holds, from: null, trace: [{ at: event.timeStamp, y: touch.clientY }] };
  };
  const onMove = (event: TouchEvent) => {
    const [touch] = event.touches;
    if (!pull) return;
    const across = Math.abs(touch.clientX - pull.x);
    const down = touch.clientY - pull.y;
    const calm = Math.hypot(across, down) <= CALM;
    if (!calm) moved = true;
    if (pull.from === null) {
      if (pull.holds && down > 0 && down >= across && event.cancelable) event.preventDefault();
      if (!pull.may) return;
      // From the first px on, or the browser takes it to load the page again
      if (down > 0 && down >= across && event.cancelable) event.preventDefault();
      if (calm) return;
      if (down <= across) {
        pull.may = false;
        return;
      }
      pull.from = down;
    }
    if (event.cancelable) event.preventDefault();
    stand(Math.max(0, down - pull.from), false);
    pull.trace.push({ at: event.timeStamp, y: touch.clientY });
    while (pull.trace.length > 2 && event.timeStamp - pull.trace[0].at > TRACE) pull.trace.shift();
  };
  const onEnd = (event: TouchEvent) => {
    if (moved) noTapBefore = performance.now() + TAP_AFTER;
    const ended = pull;
    pull = null;
    if (ended?.from == null) return;
    if (event.cancelable) event.preventDefault();
    const way = Math.max(0, (ended.trace.at(-1)?.y ?? ended.y) - ended.y - ended.from);
    if (event.type === 'touchend' && swipeCloses(way, endSpeed(ended.trace, event.timeStamp), sheet.offsetHeight)) {
      const held = guard();
      if (held?.isChanged()) {
        back();
        held.ask();
      } else leave();
    } else back();
  };
  const onClick = (event: MouseEvent) => {
    // Keys click as well, with no detail: they never swipe
    if (!leaving && (event.detail === 0 || performance.now() > noTapBefore)) {
      // A tap on the grip, or beside the sheet, is as quickly made by mistake
      const grip = sheet.querySelector('.realm-sheet-grip');
      const leaves = event.target === sheet || (event.target instanceof Node && grip?.contains(event.target));
      if (!leaves || !grip?.getClientRects().length || !guard()?.isChanged()) return;
      guard()?.ask();
    }
    event.preventDefault();
    event.stopImmediatePropagation();
  };

  sheet.addEventListener('touchstart', onStart, { passive: true });
  sheet.addEventListener('touchmove', onMove, { passive: false });
  sheet.addEventListener('touchend', onEnd, { passive: false });
  sheet.addEventListener('touchcancel', onEnd);
  sheet.addEventListener('click', onClick, true);
  return () => {
    sheet.removeEventListener('touchstart', onStart);
    sheet.removeEventListener('touchmove', onMove);
    sheet.removeEventListener('touchend', onEnd);
    sheet.removeEventListener('touchcancel', onEnd);
    sheet.removeEventListener('click', onClick, true);
  };
}
