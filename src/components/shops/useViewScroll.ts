/**
 * Where the page stands when a shop, its cart or its form takes the place of
 * what was there (redesign of the shops): the new view begins at its top, on
 * the way back the reader is where the view was opened.
 */
import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';

/** `depth` counts the views opened from one another */
export function useViewScroll(place: RefObject<HTMLElement | null>, depth: number): void {
  const last = useRef(0);
  const shown = useRef(depth);
  const tops = useRef<number[]>([]);

  // The browser shortens the position with the page, so the one before the change is kept from scrolling
  useEffect(() => {
    const scroller = place.current?.closest('[data-area-scroll]');
    if (!scroller) return;
    const keep = () => {
      last.current = scroller.scrollTop;
    };
    scroller.addEventListener('scroll', keep, { passive: true });
    return () => scroller.removeEventListener('scroll', keep);
  }, [place]);

  useLayoutEffect(() => {
    const before = shown.current;
    shown.current = depth;
    const scroller = place.current?.closest('[data-area-scroll]');
    if (!scroller || before === depth) return;
    if (depth > before) {
      tops.current[before] = last.current;
      scroller.scrollTop = 0;
    } else scroller.scrollTop = tops.current[depth] ?? 0;
  }, [place, depth]);
}
