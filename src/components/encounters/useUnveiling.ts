/** The moment a hidden opponent is revealed (plan 20261220 phase 8): used by its picture in the fight and by its figure on a map */
import { useEffect, useRef, useState } from 'react';

/** The animation lasts that long */
const UNVEIL_MS = 1600;

/** True for UNVEIL_MS after somebody stops being hidden */
export function useUnveiling(hidden: boolean): boolean {
  const was = useRef(hidden);
  const [unveiling, setUnveiling] = useState(false);
  useEffect(() => {
    const revealed = was.current && !hidden;
    was.current = hidden;
    if (!revealed) return;
    setUnveiling(true);
    const timer = window.setTimeout(() => setUnveiling(false), UNVEIL_MS);
    return () => window.clearTimeout(timer);
  }, [hidden]);
  return unveiling;
}
