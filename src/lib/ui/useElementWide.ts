/** Whether an element is at least `rem` wide, larger type counted: for views that stand in places of different width */
import { useLayoutEffect, useRef, useState } from 'react';

export function useElementWide(rem: number) {
  const ref = useRef<HTMLDivElement>(null);
  const [wide, setWide] = useState(false);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const measure = () => {
      // A hidden tab measures nothing and keeps its layout
      if (element.clientWidth > 0) setWide(element.clientWidth >= rem * parseFloat(getComputedStyle(document.documentElement).fontSize));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [rem]);
  return { ref, wide };
}
