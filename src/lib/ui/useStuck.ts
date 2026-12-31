/**
 * Whether a sticky bar stands at the top of its scroll area right now, told by
 * an empty element before it (redesign, stage 6).
 */
import { useEffect, useRef, useState, type RefObject } from 'react';

export function useStuck(bar: RefObject<HTMLElement | null>) {
  const sentinel = useRef<HTMLDivElement>(null);
  const [stuck, setStuck] = useState(false);
  useEffect(() => {
    const mark = sentinel.current;
    const sticky = bar.current;
    if (!mark || !sticky) return;
    // Scroll events are the only signal that also works in the box campaign pages scroll in
    let frame = 0;
    const measure = () => {
      frame = 0;
      setStuck(getComputedStyle(sticky).position === 'sticky' && mark.getBoundingClientRect().bottom < sticky.getBoundingClientRect().top - 1);
    };
    const ask = () => {
      frame ||= requestAnimationFrame(measure);
    };
    measure();
    window.addEventListener('scroll', ask, { capture: true, passive: true });
    window.addEventListener('resize', ask);
    return () => {
      window.removeEventListener('scroll', ask, { capture: true });
      window.removeEventListener('resize', ask);
      cancelAnimationFrame(frame);
    };
  }, [bar]);
  return { sentinel, stuck };
}
