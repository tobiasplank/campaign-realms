/**
 * A value once it has rested for `restMs`: what is typed digit by digit is
 * told to screen readers once, with the number that was meant ([A11Y-4]).
 */
import { useEffect, useState } from 'react';

export function useSettled<T extends string | number | boolean | null>(value: T, restMs = 800): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setSettled(value), restMs);
    return () => window.clearTimeout(timer);
  }, [value, restMs]);
  return settled;
}
