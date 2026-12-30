/**
 * The browser's back button inside a page: while something is open (an entry,
 * a form), it closes that instead of leaving the page. Opening takes one step
 * of the history; closing on the page gives it back (redesign, plan
 * 20261230_plan_redesign_foundation.md).
 */
import { useEffect, useRef } from 'react';

/** Marks the step of the browser's history an open entry stands for */
const INSIDE = 'realmInside';

/** `onBack` closes what is on top and says whether something is still open below it */
export function useBackStep(inside: boolean, onBack: () => boolean): void {
  const close = useRef(onBack);
  close.current = onBack;
  useEffect(() => {
    if (!inside) return;
    window.history.pushState({ ...window.history.state, [INSIDE]: true }, '');
    let left = false;
    const back = () => {
      if (close.current()) window.history.pushState({ ...window.history.state, [INSIDE]: true }, '');
      else left = true;
    };
    window.addEventListener('popstate', back);
    return () => {
      window.removeEventListener('popstate', back);
      // Closed on the page: the step taken for it goes as well, unless a link already leads elsewhere
      if (!left && window.history.state?.[INSIDE]) window.history.back();
    };
  }, [inside]);
}
