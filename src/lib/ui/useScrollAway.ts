/** Whether a bar of the page makes room right now, because someone reads on (rules: scrollAway.ts) */
import { useEffect, useState, type RefObject } from 'react';
import { afterScroll, atRest, type ScrollAway } from './scrollAway';

/** `stays` tells of a box that scrolls whether the bar stands there all the same; it keeps its identity */
export function useScrollAway(bar: RefObject<HTMLElement | null>, stays: (bar: HTMLElement, box: Element) => boolean): boolean {
  const [away, setAway] = useState(false);
  useEffect(() => {
    // Which box scrolls depends on the page and on how much stands in it, so every box around the bar counts
    const boxes = new WeakMap<Element, ScrollAway>();
    const onScroll = ({ target }: Event) => {
      const box = target instanceof Document ? target.scrollingElement : target;
      if (!(box instanceof Element) || !bar.current || !box.contains(bar.current)) return;
      const top = Math.min(Math.max(0, box.scrollTop), box.scrollHeight - box.clientHeight);
      const next = afterScroll(boxes.get(box) ?? atRest(0), top);
      boxes.set(box, next);
      setAway(next.away && !stays(bar.current, box));
    };
    document.addEventListener('scroll', onScroll, { capture: true, passive: true });
    return () => document.removeEventListener('scroll', onScroll, { capture: true });
  }, [bar, stays]);
  return away;
}
